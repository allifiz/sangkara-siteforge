import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import {
  branchForGeneration,
  type CloudLaunchOutcome,
  type CodexCloudProvider,
  type GenerationArtifactValidator,
  type GenerationLease,
  type GenerationRepositoryVerifier,
} from "../../../contracts/generation";
import {
  generationArtifactPrefix,
  generationPrompt,
  prepareGenerationContext,
  type GenerationAssetAccess,
} from "./context";
import { GenerationSourceRejected } from "./repository";
import {
  GenerationStoreError,
  type GenerationTerminalStatus,
  type PostgresGenerationStore,
} from "./store";

export class SandboxArtifactRejected extends Error {
  constructor() {
    super("SANDBOX_ARTIFACT_REJECTED");
  }
}

const limitsSchema = z.strictObject({
  globalLimit: z.number().int().min(1).max(100).default(1),
  perProjectLimit: z.number().int().min(1).max(100).default(1),
  leaseSeconds: z.number().int().min(15).max(3600).default(90),
});

type Prepared = NonNullable<
  Awaited<ReturnType<typeof prepareGenerationContext>>
>;
type Sandbox = { repository: string; baseCommit: string; sourceRoot: string };
type WorkerStore = Pick<
  PostgresGenerationStore,
  | "claim"
  | "renew"
  | "context"
  | "appendEvent"
  | "arm"
  | "recordLaunchOutcome"
  | "rejectPreflight"
  | "defer"
  | "rejectSource"
  | "denyValidation"
  | "recordSource"
  | "recordTerminalStatus"
  | "finish"
  | "settleCancellation"
>;

export function createGenerationWorker(
  dependencies: {
    store: WorkerStore;
    sandbox(projectId: string): Sandbox | null;
    repository: {
      verify(
        input: Parameters<GenerationRepositoryVerifier["verify"]>[0] & {
          authorizedRoot: string;
        },
      ): ReturnType<GenerationRepositoryVerifier["verify"]>;
      branchHead(
        attempt: GenerationLease["attempt"],
        signal: AbortSignal,
      ): Promise<string | null>;
    };
    // Only wire an independently verified, read-only provider implementation.
    terminalStatus?(
      thread: string,
      signal: AbortSignal,
    ): Promise<GenerationTerminalStatus | null>;
    authorizeAssets: GenerationAssetAccess;
    materialize(context: Prepared, signal: AbortSignal): Promise<string>;
    provider(prompt: string): CodexCloudProvider;
    validator: {
      validate(
        input: Parameters<GenerationArtifactValidator["validate"]>[0] & {
          artifactPrefix: string;
          approvedAssets: Prepared["manifest"]["assets"];
        },
      ): ReturnType<GenerationArtifactValidator["validate"]>;
    };
  },
  limits: z.input<typeof limitsSchema> = {},
) {
  const settings = limitsSchema.parse(limits);
  const { store } = dependencies;

  async function process(lease: GenerationLease, signal: AbortSignal) {
    const { task, attempt } = lease;
    const context = await store.context(lease);
    const hasTerminalEvidence =
      (context?.launchOutcome?.kind === "reported_complete" &&
        context.threadId === context.launchOutcome.threadId) ||
      (context?.terminalStatus?.state === "completed" &&
        context.threadId === context.terminalStatus.threadId);

    if (
      !hasTerminalEvidence &&
      context?.threadId &&
      dependencies.terminalStatus &&
      (task.state === "reconciling" || task.state === "cancel_requested")
    ) {
      const status = await dependencies
        .terminalStatus(context.threadId, signal)
        .catch(() => null);
      if (status?.threadId.toLowerCase() === context.threadId) {
        signal.throwIfAborted();
        await store.recordTerminalStatus(lease, status);
        return;
      }
    }

    if (task.state === "cancel_requested") {
      // SQL also permits cancellation of an attempt whose launch was never reserved.
      if (hasTerminalEvidence || context?.launchReserved === false)
        await store.settleCancellation(lease);
      else await store.defer(lease);
      return;
    }

    if (task.state === "validating") {
      if (!context?.source) throw new GenerationStoreError("STORE_UNAVAILABLE");
      let artifact;
      try {
        const prepared = context.authorized
          ? await prepareGenerationContext(
              lease,
              context,
              dependencies.authorizeAssets,
              signal,
            )
          : null;
        if (!prepared) {
          await store.denyValidation(lease);
          return;
        }
        artifact = await dependencies.validator.validate({
          attempt,
          projectId: task.projectId,
          source: context.source,
          artifactPrefix: generationArtifactPrefix(lease),
          approvedAssets: prepared.manifest.assets,
          signal,
        });
      } catch (error) {
        if (error instanceof SandboxArtifactRejected)
          await store.denyValidation(lease);
        else await store.defer(lease);
        return;
      }
      signal.throwIfAborted();
      await store.finish(lease, artifact);
      return;
    }

    if (task.state === "reconciling") {
      let source;
      try {
        if (!context) throw new GenerationStoreError("STORE_UNAVAILABLE");
        source = await dependencies.repository.verify({
          attempt,
          authorizedRoot: context.sourceRoot,
          signal,
        });
      } catch (error) {
        if (error instanceof GenerationSourceRejected && hasTerminalEvidence)
          await store.rejectSource(lease);
        else await store.defer(lease);
        return;
      }
      if (source && hasTerminalEvidence)
        await store.recordSource(lease, source);
      else await store.defer(lease, source);
      return;
    }

    if (
      task.state !== "running" ||
      attempt.branch !== branchForGeneration(task.id, attempt.id)
    ) {
      throw new GenerationStoreError("STORE_UNAVAILABLE");
    }

    const sandbox = dependencies.sandbox(task.projectId);
    if (
      !sandbox ||
      sandbox.repository !== attempt.repository ||
      sandbox.baseCommit !== attempt.baseCommit ||
      sandbox.sourceRoot !== context?.sourceRoot
    ) {
      await store.rejectPreflight(lease, "mapping_denied");
      return;
    }
    let provider: CodexCloudProvider;
    let denial: "context_denied" | "branch_exists" | null = null;
    try {
      const existingRef = await dependencies.repository.branchHead(
        attempt,
        signal,
      );
      if (existingRef) denial = "branch_exists";
      const prepared =
        denial || !context?.authorized
          ? null
          : await prepareGenerationContext(
              lease,
              context,
              dependencies.authorizeAssets,
              signal,
            );
      if (prepared) {
        const manifest = await dependencies.materialize(prepared, signal);
        provider = dependencies.provider(
          generationPrompt(lease, sandbox.sourceRoot, manifest),
        );
      } else {
        await store.rejectPreflight(lease, denial ?? "context_denied");
        return;
      }
    } catch (error) {
      if (error instanceof GenerationStoreError) throw error;
      await store.rejectPreflight(lease, "preflight_unavailable");
      return;
    }

    signal.throwIfAborted();
    if (!(await store.arm(lease))) return;
    let outcome: CloudLaunchOutcome;
    try {
      outcome = await provider.launch({
        task,
        attempt,
        signal,
        appendEvent: (event, eventSignal) =>
          store.appendEvent(lease, event, eventSignal),
      });
    } catch {
      outcome = {
        kind: "reconciliation_required",
        reason: "cli_failed",
        threadId: null,
      };
    }
    await store.recordLaunchOutcome(lease, outcome);
  }

  return async function runNext(signal: AbortSignal) {
    signal.throwIfAborted();
    const lease = await store.claim(settings);
    if (!lease) return false;
    const local = new AbortController();
    const stopped = new AbortController();
    const workSignal = AbortSignal.any([signal, local.signal]);
    const heartbeat = (async () => {
      try {
        while (!workSignal.aborted && !stopped.signal.aborted) {
          await sleep((settings.leaseSeconds * 1000) / 3, undefined, {
            signal: stopped.signal,
          });
          const updated = await store.renew(lease, settings.leaseSeconds);
          if (
            updated.task.state === "cancel_requested" &&
            lease.task.state !== "cancel_requested"
          )
            local.abort();
        }
      } catch {
        if (!stopped.signal.aborted) local.abort();
      }
    })();
    try {
      await process(lease, workSignal);
    } catch (error) {
      if (
        !(
          error instanceof GenerationStoreError && error.code === "LEASE_LOST"
        ) &&
        !workSignal.aborted
      )
        throw error;
    } finally {
      stopped.abort();
      await heartbeat;
    }
    return true;
  };
}
