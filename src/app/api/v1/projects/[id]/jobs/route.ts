import { respond } from "@/modules/dashboard/server";

export async function GET(
  _request: Request,
  { params }: RouteContext<"/api/v1/projects/[id]/jobs">,
) {
  const { id } = await params;
  return respond(async (service) => ({ items: await service.jobs(id) }));
}
