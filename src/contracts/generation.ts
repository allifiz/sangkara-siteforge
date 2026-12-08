import { z } from "zod";
import { id } from "./primitives";

const timestamp = z.iso.datetime({ offset: true });
export const gitCommit = z.string().regex(/^[a-f0-9]{40}$/);
const sha256 = z.string().regex(/^[a-f0-9]{64}$/);
const repository = z
  .string()
  .max(120)
  .regex(/^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9_][A-Za-z0-9_.-]*$/);
const generationBranchSegments = z.tuple([
  z.literal("siteforge"),
  z.literal("generation"),
  id,
  id,
]);
export const generationBranch = z
  .string()
  .refine(
    (branch) =>
      branch === branch.toLowerCase() &&
      generationBranchSegments.safeParse(branch.split("/")).success,
    "Expected a generation branch with lowercase task and attempt UUIDs",
  );
const provider = z.enum(["quick_generate", "codex_cloud"]);
const lifecycle = z.enum([
  "queued",
  "running",
  "reconciling",
  "validating",
  "succeeded",
  "failed",
  "cancel_requested",
  "canceled",
]);

export const generationTask = z.object({
  id,
  projectId: id,
  requestedBy: id,
  approvedContentId: id,
  parentTaskId: id.nullable(),
  provider,
  state: lifecycle,
  createdAt: timestamp,
});

export const generationAttempt = z.object({
  id,
  taskId: id,
  number: z.number().int().positive(),
  state: lifecycle,
  repository: repository,
  baseCommit: gitCommit,
  branch: generationBranch,
  createdAt: timestamp,
});

export const threadId = z.uuid();
export const agentSession = z.object({
  attemptId: id,
  threadId,
  observedAt: timestamp,
});

export const generationEvent = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("thread_observed"), threadId }),
  z.strictObject({
    kind: z.literal("activity"),
    stage: z.enum([
      "turn_started",
      "working",
      "command",
      "file_change",
      "turn_completed",
      "turn_failed",
    ]),
  }),
]);

export const storedGenerationEvent = z.object({
  attemptId: id,
  sequence: z.number().int().positive(),
  observedAt: timestamp,
  event: generationEvent,
});

export const repositoryBranch = z.object({
  repository,
  name: generationBranch,
  baseCommit: gitCommit,
  commit: gitCommit,
  verifiedAt: timestamp,
});

export const generatedArtifact = z.object({
  id,
  attemptId: id,
  projectId: id,
  source: repositoryBranch,
  sha256,
  validation: z.object({
    runId: id,
    policyVersion: z.string().min(1).max(80),
    checkedAt: timestamp,
    security: z.enum(["passed", "failed"]),
    build: z.enum(["passed", "failed"]),
    responsive: z.enum(["passed", "failed"]),
  }),
});

export const deploymentResult = z.discriminatedUnion("state", [
  z.object({
    state: z.literal("withheld"),
    artifactId: id,
    reason: z.enum(["approval_required", "validation_failed", "policy_denied"]),
  }),
  z.object({
    state: z.literal("protected"),
    artifactId: id,
    releaseId: id,
    deploymentId: z.string().min(1).max(200),
  }),
  z.object({
    state: z.literal("failed"),
    artifactId: id,
    code: z.enum(["provider_failed", "reconciliation_required"]),
  }),
]);

export type GenerationTask = z.infer<typeof generationTask>;
export type GenerationAttempt = z.infer<typeof generationAttempt>;
export type GenerationEvent = z.infer<typeof generationEvent>;
export type AgentSession = z.infer<typeof agentSession>;
export type GeneratedArtifact = z.infer<typeof generatedArtifact>;
export type RepositoryBranch = z.infer<typeof repositoryBranch>;
export type DeploymentResult = z.infer<typeof deploymentResult>;

export type CloudLaunchOutcome =
  | {
      kind: "not_started";
      reason:
        "version_mismatch" | "version_unavailable" | "aborted" | "spawn_failed";
    }
  | { kind: "reported_complete"; threadId: string }
  | {
      kind: "reconciliation_required";
      reason:
        | "aborted"
        | "timeout"
        | "cli_failed"
        | "invalid_stream"
        | "event_store_failed"
        | "incomplete_stream";
      threadId: string | null;
    };

export interface CodexCloudProvider {
  launch(input: {
    task: GenerationTask;
    attempt: GenerationAttempt;
    signal: AbortSignal;
    /** Persist under the worker lease before resolving. Never expose thread IDs in the browser projection. */
    appendEvent(event: GenerationEvent, signal: AbortSignal): Promise<void>;
  }): Promise<CloudLaunchOutcome>;
}

export interface GenerationRepositoryVerifier {
  verify(input: {
    attempt: GenerationAttempt;
    signal: AbortSignal;
  }): Promise<RepositoryBranch | null>;
}

export interface GenerationArtifactValidator {
  validate(input: {
    attempt: GenerationAttempt;
    projectId: string;
    source: RepositoryBranch;
    signal: AbortSignal;
  }): Promise<GeneratedArtifact>;
}

export function branchForGeneration(taskId: string, attemptId: string) {
  return `siteforge/generation/${id.parse(taskId).toLowerCase()}/${id.parse(attemptId).toLowerCase()}`;
}

export interface GenerationLease {
  task: GenerationTask;
  attempt: GenerationAttempt;
  token: string;
  expiresAt: string;
}

/** Worker-owned durable boundary. Claim and slot reservation are one transaction. */
export interface GenerationStore {
  claim(input: {
    globalLimit: number;
    perProjectLimit: number;
    leaseSeconds: number;
  }): Promise<GenerationLease | null>;
  renew(lease: GenerationLease, leaseSeconds: number): Promise<GenerationLease>;
  appendEvent(
    lease: GenerationLease,
    event: GenerationEvent,
    signal: AbortSignal,
  ): Promise<void>;
  recordLaunchOutcome(
    lease: GenerationLease,
    outcome: CloudLaunchOutcome,
  ): Promise<void>;
}
