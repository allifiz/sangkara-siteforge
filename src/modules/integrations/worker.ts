import type { JobLease } from "../../contracts/jobs";
import type { PreviewPublisher } from "../../contracts/providers";
import {
  type approvedPreviewContent,
  type PreviewArtifact,
} from "../../contracts/preview";
import type { z } from "zod";
import { ProviderError } from "./http";
import { QueueError, type PostgresJobQueue } from "./queue";
import { publicationOperation } from "./static-artifact";

export type VerifyPermission = (input: {
  artifact: PreviewArtifact;
  approvedContent: z.infer<typeof approvedPreviewContent>;
  signal: AbortSignal;
}) => Promise<boolean>;

export async function runPublication(
  queue: Pick<
    PostgresJobQueue,
    "publicationInput" | "complete" | "state" | "fail"
  >,
  lease: JobLease,
  publisher: PreviewPublisher,
  verifyPermission: VerifyPermission,
  signal: AbortSignal,
) {
  if (lease.request.payload.kind !== "publish_preview")
    throw new TypeError("Expected a publication lease");
  const input = await queue.publicationInput(lease);
  if (!input) {
    await queue
      .fail(lease, { code: "PREVIEW_MISSING", retryable: false })
      .catch((error: unknown) => {
        if (!(error instanceof QueueError && error.code === "LEASE_LOST"))
          throw error;
      });
    return;
  }
  const remaining = Date.parse(lease.expiresAt) - Date.now();
  const deadline = AbortSignal.any([
    signal,
    AbortSignal.timeout(Math.max(0, remaining)),
  ]);
  let deployment;
  try {
    deadline.throwIfAborted();
    if (!(await verifyPermission({ ...input, signal: deadline }))) {
      await queue.fail(lease, {
        code: "ASSET_PERMISSION_REQUIRED",
        retryable: false,
      });
      return;
    }
    deadline.throwIfAborted();
    deployment =
      input.deployment ??
      (await publisher.publish(input.artifact, {
        idempotencyKey: publicationOperation(input.artifact),
        signal: deadline,
      }));
  } catch (error) {
    if (error instanceof QueueError) throw error;
    const failure =
      error instanceof ProviderError
        ? error
        : new ProviderError("PROVIDER_UNAVAILABLE", true);
    await queue.fail(lease, failure);
    return;
  }

  try {
    return await queue.complete(lease, { kind: "publish_preview", deployment });
  } catch (error) {
    if (!(error instanceof QueueError) || error.code !== "QUEUE_UNAVAILABLE")
      throw error;
    if ((await queue.state(lease.id)) === "succeeded") return "committed";
    // Leave an uncertain completion to lease recovery. The next worker reconciles the deployment.
    throw error;
  }
}

export async function runNextPublication(
  queue: Pick<
    PostgresJobQueue,
    "claim" | "publicationInput" | "complete" | "state" | "fail"
  >,
  publisherForLease: (lease: JobLease) => PreviewPublisher,
  verifyPermission: VerifyPermission,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const lease = await queue.claim(["publish_preview"], 120);
  if (lease)
    return runPublication(
      queue,
      lease,
      publisherForLease(lease),
      verifyPermission,
      signal,
    );
}
