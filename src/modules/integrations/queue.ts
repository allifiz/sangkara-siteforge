import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  enqueueJob,
  jobResult,
  jobState,
  type EnqueueJob,
  type JobLease,
  type JobQueue,
  type JobResult,
} from "../../contracts/jobs";
import {
  approvedPreviewContent,
  previewArtifact,
  publishedPreview,
} from "../../contracts/preview";
import { id } from "../../contracts/primitives";

const leaseSchema = z.object({
  id,
  request: enqueueJob,
  token: id,
  expiresAt: z.iso.datetime({ offset: true }),
  attempt: z.number().int().positive(),
});

export class QueueError extends Error {
  constructor(readonly code: "CONFLICT" | "LEASE_LOST" | "QUEUE_UNAVAILABLE") {
    super(code);
  }
}

export class PostgresJobQueue implements JobQueue {
  constructor(private readonly client: Pick<SupabaseClient, "rpc">) {}

  private async call<T>(
    name: string,
    args: Record<string, unknown>,
    schema: z.ZodType<T>,
  ): Promise<T> {
    const { data, error } = await this.client.rpc(`siteforge_${name}`, args);
    if (error)
      throw new QueueError(
        error.code === "23505" ? "CONFLICT" : "QUEUE_UNAVAILABLE",
      );
    const parsed = schema.safeParse(data);
    if (!parsed.success) throw new QueueError("QUEUE_UNAVAILABLE");
    return parsed.data;
  }

  async enqueue(input: EnqueueJob) {
    const request = enqueueJob.parse(input);
    return {
      id: await this.call(
        "enqueue",
        {
          p_project: request.projectId,
          p_key: request.idempotencyKey,
          p_payload: request.payload,
        },
        id,
      ),
    };
  }

  enqueuePublication(actor: string, input: EnqueueJob) {
    const request = enqueueJob.parse(input);
    if (request.payload.kind !== "publish_preview")
      throw new TypeError("Expected a publication job");
    return this.call(
      "enqueue_publication",
      {
        p_actor: id.parse(actor),
        p_project: request.projectId,
        p_key: request.idempotencyKey,
        p_preview: request.payload.previewId,
      },
      id.nullable(),
    );
  }

  claim(kinds: EnqueueJob["payload"]["kind"][], seconds: number) {
    return this.call(
      "claim",
      { p_kinds: kinds, p_seconds: seconds },
      leaseSchema.nullable(),
    );
  }

  private fence(lease: JobLease) {
    return { p_id: id.parse(lease.id), p_token: id.parse(lease.token) };
  }

  async renew(lease: JobLease, seconds: number) {
    const renewed = await this.call(
      "renew",
      { ...this.fence(lease), p_seconds: seconds },
      leaseSchema.nullable(),
    );
    if (!renewed) throw new QueueError("LEASE_LOST");
    return renewed;
  }

  complete(lease: JobLease, result: JobResult) {
    return this.call(
      "complete",
      { ...this.fence(lease), p_result: jobResult.parse(result) },
      z.enum(["committed", "lease_lost"]),
    );
  }

  async fail(lease: JobLease, failure: { code: string; retryable: boolean }) {
    const updated = await this.call(
      "fail",
      {
        ...this.fence(lease),
        p_code: failure.code,
        p_retry: failure.retryable,
      },
      z.boolean(),
    );
    if (!updated) throw new QueueError("LEASE_LOST");
  }

  state(jobId: string) {
    return this.call(
      "job_state",
      { p_id: id.parse(jobId) },
      jobState.nullable(),
    );
  }

  publicationInput(lease: JobLease) {
    return this.call(
      "publication_input",
      this.fence(lease),
      z
        .object({
          artifact: previewArtifact,
          approvedContent: approvedPreviewContent,
          deployment: publishedPreview.nullable(),
        })
        .nullable(),
    );
  }

  async reserveDeployment(lease: JobLease, operationId: string) {
    const reserved = await this.call(
      "reserve_deployment",
      { ...this.fence(lease), p_operation: operationId },
      z.boolean().nullable(),
    );
    if (reserved === null) throw new QueueError("LEASE_LOST");
    return reserved;
  }
}
