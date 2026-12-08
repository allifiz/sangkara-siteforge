import { drainDemoJobs } from "@/modules/mvp/demo";
import { createSessionReader } from "@/server/auth/session";
import { enqueuePublicationRequest } from "@/modules/integrations/publication-request";
import { createJobQueue } from "@/modules/integrations/server";

export async function POST(
  request: Request,
  { params }: RouteContext<"/api/v1/publishing/[id]">,
) {
  const { id } = await params;
  const response = await enqueuePublicationRequest(request, id, {
    session: createSessionReader,
    queue: createJobQueue,
  });
  if (response.status === 202) await drainDemoJobs();
  return response;
}
