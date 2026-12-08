import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  deploymentResult,
  generatedArtifact,
  generationAttempt,
  generationEvent,
  generationTask,
  gitCommit,
  repositoryBranch,
  threadId,
  type CloudLaunchOutcome,
  type GenerationEvent,
  type GenerationLease,
  type GenerationStore,
} from "../../../contracts/generation";
import { previewRendererInput } from "../../../contracts/preview";
import { id, label } from "../../../contracts/primitives";

export const briefSchema = z.strictObject({
  conceptId: id,
  specification: previewRendererInput.shape.specification,
  title: label,
});

const leaseSchema = z.object({
  task: generationTask,
  attempt: generationAttempt,
  token: id,
  expiresAt: z.iso.datetime({ offset: true }),
});

const normalizedThread = threadId.transform((thread) => thread.toLowerCase());

const outcomeSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("not_started"),
    reason: z.enum([
      "version_mismatch",
      "version_unavailable",
      "aborted",
      "spawn_failed",
    ]),
  }),
  z.strictObject({
    kind: z.literal("reported_complete"),
    threadId: normalizedThread,
  }),
  z.strictObject({
    kind: z.literal("reconciliation_required"),
    threadId: normalizedThread.nullable(),
    reason: z.enum([
      "aborted",
      "timeout",
      "cli_failed",
      "invalid_stream",
      "event_store_failed",
      "incomplete_stream",
    ]),
  }),
]);

const terminalStatusSchema = z.strictObject({
  threadId: normalizedThread,
  state: z.enum(["completed", "failed", "canceled"]),
  observedAt: z.iso.datetime({ offset: true }),
});
export type GenerationTerminalStatus = z.infer<typeof terminalStatusSchema>;

export const generationSourceRoot = z
  .string()
  .max(240)
  .regex(/^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/);

const contextSchema = z.object({
  sourceRoot: generationSourceRoot,
  approvedContent: previewRendererInput.shape.approvedContent,
  brief: briefSchema,
  launchOutcome: outcomeSchema.nullable(),
  launchReserved: z.boolean(),
  terminalStatus: terminalStatusSchema.nullable(),
  authorized: z.boolean(),
  source: repositoryBranch.nullable(),
  threadId: normalizedThread.nullable(),
});

const submission = z.strictObject({
  projectId: id,
  approvedContentId: id,
  parentTaskId: id.nullable(),
  idempotencyKey: z.string().trim().min(1).max(200),
  conceptId: id,
});

const progressSchema = z.object({
  id,
  state: generationTask.shape.state,
  parentTaskId: id.nullable(),
  attemptId: id.nullable(),
  attemptNumber: z.number().int().positive().nullable(),
  source: repositoryBranch.nullable(),
  delivery: deploymentResult.nullable(),
  validation: generatedArtifact.shape.validation.nullable(),
  resolutionCode: z.string().nullable(),
  events: z
    .array(
      z.object({
        sequence: z.number().int().positive(),
        observedAt: z.iso.datetime({ offset: true }),
        stage: generationEvent.options[1].shape.stage,
      }),
    )
    .max(100),
});

export type GenerationSubmission = z.infer<typeof submission>;

export class GenerationStoreError extends Error {
  constructor(readonly code: "LEASE_LOST" | "CONFLICT" | "STORE_UNAVAILABLE") {
    super(code);
  }
}

export class PostgresGenerationStore implements GenerationStore {
  constructor(private readonly client: Pick<SupabaseClient, "rpc">) {}

  private async rpc<T>(
    name: string,
    args: Record<string, unknown>,
    schema: z.ZodType<T>,
    signal?: AbortSignal,
  ) {
    signal?.throwIfAborted();
    const query = this.client.rpc(`siteforge_generation_${name}`, args);
    const { error, data } = await (signal ? query.abortSignal(signal) : query);
    if (error)
      throw new GenerationStoreError(
        error.code === "SF001"
          ? "LEASE_LOST"
          : error.code === "23505"
            ? "CONFLICT"
            : "STORE_UNAVAILABLE",
      );
    const parsed = schema.safeParse(data);
    if (!parsed.success) throw new GenerationStoreError("STORE_UNAVAILABLE");
    return parsed.data;
  }

  enqueue(
    actor: string,
    input: GenerationSubmission,
    sandbox: { repository: string; baseCommit: string; sourceRoot: string },
  ) {
    const request = submission.parse(input);
    return this.rpc(
      "enqueue",
      {
        p_actor: id.parse(actor),
        p_project: request.projectId,
        p_snapshot: request.approvedContentId,
        p_parent: request.parentTaskId,
        p_key: request.idempotencyKey,
        p_concept: request.conceptId,
        p_repository: generationAttempt.shape.repository.parse(
          sandbox.repository,
        ),
        p_base: gitCommit.parse(sandbox.baseCommit),
        p_root: generationSourceRoot.parse(sandbox.sourceRoot),
      },
      id.nullable(),
    );
  }

  claim({
    globalLimit,
    perProjectLimit,
    leaseSeconds,
  }: Parameters<GenerationStore["claim"]>[0]) {
    return this.rpc(
      "claim",
      {
        p_global: globalLimit,
        p_project: perProjectLimit,
        p_seconds: leaseSeconds,
      },
      leaseSchema.nullable(),
    );
  }

  private fence(lease: GenerationLease) {
    return { p_id: id.parse(lease.task.id), p_token: id.parse(lease.token) };
  }

  renew(lease: GenerationLease, leaseSeconds: number) {
    return this.rpc(
      "renew",
      { ...this.fence(lease), p_seconds: leaseSeconds },
      leaseSchema,
    );
  }

  async appendEvent(
    lease: GenerationLease,
    event: GenerationEvent,
    signal: AbortSignal,
  ) {
    await this.rpc(
      "event",
      { ...this.fence(lease), p_event: generationEvent.parse(event) },
      z.null(),
      signal,
    );
  }

  context(lease: GenerationLease) {
    return this.rpc("context", this.fence(lease), contextSchema.nullable());
  }

  arm(lease: GenerationLease) {
    return this.rpc("arm", this.fence(lease), z.boolean());
  }

  cancel(actor: string, projectId: string, taskId: string) {
    return this.rpc(
      "cancel",
      {
        p_actor: id.parse(actor),
        p_project: id.parse(projectId),
        p_id: id.parse(taskId),
      },
      z.boolean(),
    );
  }

  progress(
    actor: string,
    projectId: string,
    taskId: string,
    cursor: { attemptId: string; sequence: number } | null = null,
  ) {
    return this.rpc(
      "progress",
      {
        p_actor: id.parse(actor),
        p_project: id.parse(projectId),
        p_id: id.parse(taskId),
        p_attempt: cursor ? id.parse(cursor.attemptId) : null,
        p_after: cursor
          ? z.number().int().min(0).max(2000).parse(cursor.sequence)
          : 0,
      },
      progressSchema.nullable(),
    );
  }

  private async transition(
    lease: GenerationLease,
    action: string,
    data: unknown = {},
  ) {
    await this.rpc(
      "transition",
      { ...this.fence(lease), p_action: action, p_data: data },
      z.null(),
    );
  }

  recordLaunchOutcome(lease: GenerationLease, outcome: CloudLaunchOutcome) {
    return this.transition(lease, "launch", outcomeSchema.parse(outcome));
  }

  rejectPreflight(
    lease: GenerationLease,
    reason:
      | "context_denied"
      | "branch_exists"
      | "mapping_denied"
      | "preflight_unavailable",
  ) {
    return this.transition(lease, "preflight", { reason });
  }

  defer(
    lease: GenerationLease,
    observed?: z.infer<typeof repositoryBranch> | null,
  ) {
    return this.transition(
      lease,
      "wait",
      observed ? repositoryBranch.parse(observed) : {},
    );
  }

  denyValidation(lease: GenerationLease) {
    return this.transition(lease, "deny_validation");
  }

  rejectSource(lease: GenerationLease) {
    return this.transition(lease, "reject_source");
  }

  recordTerminalStatus(
    lease: GenerationLease,
    status: GenerationTerminalStatus,
  ) {
    return this.transition(
      lease,
      "terminal_status",
      terminalStatusSchema.parse(status),
    );
  }

  recordSource(
    lease: GenerationLease,
    source: z.infer<typeof repositoryBranch>,
  ) {
    return this.transition(lease, "source", repositoryBranch.parse(source));
  }

  finish(lease: GenerationLease, artifact: z.infer<typeof generatedArtifact>) {
    return this.transition(
      lease,
      "validated",
      generatedArtifact.parse(artifact),
    );
  }

  settleCancellation(lease: GenerationLease) {
    return this.transition(lease, "cancel_observed");
  }
}

export async function enqueueGeneration(
  store: Pick<PostgresGenerationStore, "enqueue">,
  actor: string,
  input: GenerationSubmission,
  resolveSandbox: (
    projectId: string,
  ) => { repository: string; baseCommit: string; sourceRoot: string } | null,
) {
  const request = submission.parse(input);
  const sandbox = resolveSandbox(request.projectId);
  if (!sandbox) return null;
  return store.enqueue(actor, request, sandbox);
}
