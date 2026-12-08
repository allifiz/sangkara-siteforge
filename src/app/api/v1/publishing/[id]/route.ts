import { createSessionReader } from "@/server/auth/session";
import { enqueuePublicationRequest } from "@/modules/integrations/publication-request";
import { createJobQueue } from "@/modules/integrations/server";

export async function POST(
  request: Request,
  { params }: RouteContext<"/api/v1/publishing/[id]">,
) {
  const { id } = await params;
  return enqueuePublicationRequest(request, id, {
    session: createSessionReader,
    queue: createJobQueue,
  });
}
