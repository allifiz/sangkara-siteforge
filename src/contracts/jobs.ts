import { z } from "zod";
import { analysis } from "./analysis";
import { conceptSet } from "./design";
import { previewArtifact, publishedPreview } from "./preview";
import { id } from "./primitives";

export const jobPayload = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("analyze"),
    sourceVersion: z.number().int().positive(),
  }),
  z.object({ kind: z.literal("generate_concepts"), analysisId: id }),
  z.object({
    kind: z.literal("render_preview"),
    conceptId: id,
    approvedContentId: id,
  }),
  z.object({ kind: z.literal("publish_preview"), previewId: id }),
]);

export const enqueueJob = z.object({
  projectId: id,
  schemaVersion: z.literal(1),
  idempotencyKey: z.string().trim().min(1).max(200),
  payload: jobPayload,
});
export const jobResult = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("analyze"), analysis }),
  z.object({ kind: z.literal("generate_concepts"), concepts: conceptSet }),
  z.object({ kind: z.literal("render_preview"), artifact: previewArtifact }),
  z.object({
    kind: z.literal("publish_preview"),
    deployment: publishedPreview,
  }),
]);

export type JobResult = z.infer<typeof jobResult>;

export const jobState = z.enum(["queued", "running", "succeeded", "failed"]);
export type EnqueueJob = z.infer<typeof enqueueJob>;
export type JobState = z.infer<typeof jobState>;
export interface JobLease {
  id: string;
  request: EnqueueJob;
  token: string;
  expiresAt: string;
  attempt: number;
}
export interface JobQueue {
  enqueue(input: EnqueueJob): Promise<{ id: string }>;
  claim(
    kinds: EnqueueJob["payload"]["kind"][],
    leaseSeconds: number,
  ): Promise<JobLease | null>;
  renew(lease: JobLease, leaseSeconds: number): Promise<JobLease>;
  /** Persist the domain result and mark succeeded in a single lease-fenced transaction. */
  complete(
    lease: JobLease,
    result: JobResult,
  ): Promise<"committed" | "lease_lost">;
  fail(
    lease: JobLease,
    failure: { code: string; retryable: boolean },
  ): Promise<void>;
}
