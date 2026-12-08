import { z } from "zod";
import { id } from "./domain";

export const jobPayload = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("analyze"),
    sourceVersion: z.number().int().positive(),
  }),
  z.object({ kind: z.literal("generate_concepts"), analysisId: id }),
  z.object({ kind: z.literal("render_preview"), conceptId: id }),
  z.object({ kind: z.literal("publish_preview"), previewId: id }),
]);

export const enqueueJob = z.object({
  projectId: id,
  schemaVersion: z.literal(1),
  idempotencyKey: z.string().trim().min(1).max(200),
  payload: jobPayload,
});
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
  succeed(lease: JobLease): Promise<void>;
  fail(
    lease: JobLease,
    failure: { code: string; retryable: boolean },
  ): Promise<void>;
}
