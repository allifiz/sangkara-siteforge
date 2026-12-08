import { isSameOrigin } from "../../server/request-origin";
import type { ApiResult } from "../../contracts/api";
import { id } from "../../contracts/domain";
import { enqueueJob } from "../../contracts/jobs";

type EnqueueOutcome =
  { kind: "queued"; jobId: string } | { kind: "missing" | "conflict" };

export type AnalysisEnqueueDependencies = {
  getUserId(): Promise<string | null>;
  enqueueCurrentSource(projectId: string, key: string): Promise<EnqueueOutcome>;
};

const keySchema = enqueueJob.shape.idempotencyKey;

export async function enqueueAnalysis(
  request: Request,
  projectId: string,
  connect: () => Promise<AnalysisEnqueueDependencies>,
) {
  type Error = Extract<ApiResult<unknown>, { error: unknown }>["error"];
  const failure = (status: number, code: Error["code"], message: string) =>
    Response.json(
      { error: { code, message, requestId: crypto.randomUUID() } },
      { status },
    );

  const key = keySchema.safeParse(request.headers.get("Idempotency-Key"));
  if (!id.safeParse(projectId).success || !key.success) {
    return failure(
      400,
      "INVALID_INPUT",
      "A project ID and idempotency key are required.",
    );
  }
  if (!isSameOrigin(request)) {
    return failure(403, "FORBIDDEN", "The request origin is not allowed.");
  }
  try {
    const dependencies = await connect();
    if (!(await dependencies.getUserId()))
      return failure(401, "UNAUTHENTICATED", "Sign in to continue.");
    const outcome = await dependencies.enqueueCurrentSource(
      projectId,
      key.data,
    );
    if (outcome.kind === "missing")
      return failure(404, "NOT_FOUND", "Project not found.");
    if (outcome.kind === "conflict")
      return failure(
        409,
        "CONFLICT",
        "The idempotency key belongs to another request.",
      );
    if (outcome.kind !== "queued" || !id.safeParse(outcome.jobId).success)
      throw new Error("Invalid enqueue result");
    return Response.json({ data: { jobId: outcome.jobId } }, { status: 202 });
  } catch {
    return failure(500, "INTERNAL", "Could not queue website analysis.");
  }
}
