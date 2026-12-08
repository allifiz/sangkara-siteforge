import { isSameOrigin } from "../../server/request-origin";
import { z } from "zod";
import { enqueueJob } from "../../contracts/jobs";
import type { ApiResult } from "../../contracts/api";
import type { SessionReader } from "../../server/auth/session";
import { QueueError, type PostgresJobQueue } from "./queue";

const bodySchema = z.strictObject({ previewId: z.uuid() });
const statuses = {
  INVALID_INPUT: [400, "Invalid publication request"],
  UNAUTHENTICATED: [401, "Sign in to continue"],
  FORBIDDEN: [403, "Request origin is forbidden"],
  NOT_FOUND: [404, "Preview not found"],
  CONFLICT: [409, "Idempotency key already used"],
  INTERNAL: [500, "Publication could not be queued"],
} as const;

export async function enqueuePublicationRequest(
  request: Request,
  projectId: string,
  dependencies: {
    session(): Promise<SessionReader>;
    queue(): Pick<PostgresJobQueue, "enqueuePublication">;
  },
) {
  const respond = (code: keyof typeof statuses) => {
    const [status, message] = statuses[code];
    return Response.json(
      {
        error: { code, message, requestId: crypto.randomUUID() },
      } satisfies ApiResult<never>,
      { status },
    );
  };

  if (!isSameOrigin(request)) return respond("FORBIDDEN");

  try {
    const actor = await (await dependencies.session()).getUserId();
    if (!actor) return respond("UNAUTHENTICATED");
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return respond("INVALID_INPUT");
    const input = enqueueJob.safeParse({
      projectId,
      schemaVersion: 1,
      idempotencyKey: request.headers.get("idempotency-key"),
      payload: { kind: "publish_preview", ...body.data },
    });
    if (!input.success) return respond("INVALID_INPUT");
    const jobId = await dependencies
      .queue()
      .enqueuePublication(actor, input.data);
    if (!jobId) return respond("NOT_FOUND");
    return Response.json(
      { data: { jobId } } satisfies ApiResult<{ jobId: string }>,
      { status: 202 },
    );
  } catch (error) {
    return respond(
      error instanceof QueueError && error.code === "CONFLICT"
        ? "CONFLICT"
        : "INTERNAL",
    );
  }
}
