import { isSameOrigin } from "../../server/request-origin";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { ApiResult } from "../../contracts/api";
import { enqueueJob, type EnqueueJob } from "../../contracts/jobs";
import { id } from "../../contracts/primitives";

const bodySchema = z.strictObject({ analysisId: id });
export const enqueueResponse = z.discriminatedUnion("status", [
  z.object({ status: z.literal("queued"), jobId: id }),
  z.object({ status: z.enum(["missing", "conflict", "unauthenticated"]) }),
]);

export function createDesignPost(deps: {
  getUserId(): Promise<string | null>;
  enqueue(input: EnqueueJob): Promise<z.infer<typeof enqueueResponse>>;
}) {
  return async (request: Request, projectId: string) => {
    const requestId = randomUUID();
    const fail = (
      status: number,
      code: Extract<ApiResult<never>, { error: unknown }>["error"]["code"],
      message: string,
    ) => Response.json({ error: { code, message, requestId } }, { status });
    if (!isSameOrigin(request)) {
      return fail(403, "FORBIDDEN", "Request origin is not allowed");
    }
    try {
      if (!(await deps.getUserId()))
        return fail(401, "UNAUTHENTICATED", "Sign-in required");
      const key = request.headers.get("idempotency-key");
      if (
        !id.safeParse(projectId).success ||
        !key?.trim() ||
        key.length > 200 ||
        !request.body
      ) {
        return fail(400, "INVALID_INPUT", "Invalid design request");
      }
      const reader = request.body.getReader();
      const buffer = new Uint8Array(1024);
      let length = 0;
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (length + value.length > buffer.length) {
            await reader.cancel();
            return fail(400, "INVALID_INPUT", "Invalid design request");
          }
          buffer.set(value, length);
          length += value.length;
        }
      } finally {
        reader.releaseLock();
      }
      const raw: unknown = await new Response(buffer.subarray(0, length))
        .json()
        .catch(() => null);
      const body = bodySchema.safeParse(raw);
      if (!body.success)
        return fail(400, "INVALID_INPUT", "Invalid design request");
      const result = await deps.enqueue(
        enqueueJob.parse({
          projectId,
          idempotencyKey: key,
          schemaVersion: 1,
          payload: {
            kind: "generate_concepts",
            analysisId: body.data.analysisId,
          },
        }),
      );
      switch (result.status) {
        case "queued":
          return Response.json(
            { data: { jobId: result.jobId } },
            { status: 202 },
          );
        case "missing":
          return fail(404, "NOT_FOUND", "Project or analysis unavailable");
        case "conflict":
          return fail(409, "CONFLICT", "Idempotency key is already in use");
        case "unauthenticated":
          return fail(401, "UNAUTHENTICATED", "Sign-in required");
      }
    } catch {
      return fail(500, "INTERNAL", "Could not enqueue design job");
    }
  };
}
