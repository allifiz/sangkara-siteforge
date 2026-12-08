import { DashboardError } from "@/modules/dashboard/service";
import { z } from "zod";
import { projectWorkflow, renderPreviewRequest } from "@/contracts/api";
import { enqueueJob } from "@/contracts/jobs";
import { dashboardClient } from "@/modules/dashboard/supabase";
import { checkOrigin, readProjectBody } from "@/modules/dashboard/server";
import { createSessionReader } from "@/server/auth/session";
import {
  demoAsset,
  demoEnabled,
  demoRpc,
  drainDemoJobs,
} from "@/modules/mvp/demo";

const keySchema = enqueueJob.shape.idempotencyKey;
const renderQueued = z.object({ jobId: z.uuid() });

async function workflow(request: Request, projectId: string) {
  const failure = (status: number, code: string) =>
    Response.json(
      {
        error: {
          code,
          message: "The workflow request could not be completed.",
          requestId: crypto.randomUUID(),
        },
      },
      { status },
    );
  try {
    if (!z.uuid().safeParse(projectId).success)
      return failure(400, "INVALID_INPUT");
    const actor = await (await createSessionReader()).getUserId();
    if (!actor) return failure(401, "UNAUTHENTICATED");
    const args: Record<string, string> = { p_project: projectId };
    if (request.method === "POST") {
      checkOrigin(request);
      const parsed = renderPreviewRequest.safeParse(
        await readProjectBody(request),
      );
      const key = keySchema.safeParse(request.headers.get("idempotency-key"));
      if (!parsed.success || !key.success) return failure(400, "INVALID_INPUT");
      Object.assign(args, {
        p_concept: parsed.data.conceptId,
        p_snapshot: parsed.data.approvedContentId,
        p_key: key.data,
      });
    }
    const client = demoEnabled()
      ? { rpc: demoRpc(actor) }
      : await dashboardClient();
    const { data, error } = await client.rpc("siteforge_workflow", args);
    if (error?.code === "23505") return failure(409, "CONFLICT");
    if (error) return failure(500, "INTERNAL");
    if (!data) return failure(404, "NOT_FOUND");
    const output =
      request.method === "POST"
        ? renderQueued.parse(data)
        : projectWorkflow.parse(
            demoEnabled()
              ? { ...data, demoAsset: await demoAsset(projectId) }
              : data,
          );
    if (request.method === "POST") await drainDemoJobs();
    return Response.json(
      { data: output },
      {
        status: request.method === "POST" ? 202 : 200,
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error) {
    if (error instanceof DashboardError)
      return failure(error.status, error.code);
    return failure(500, "INTERNAL");
  }
}

export async function GET(
  request: Request,
  { params }: RouteContext<"/api/v1/projects/[id]/workflow">,
) {
  return workflow(request, (await params).id);
}

export const POST = GET;
