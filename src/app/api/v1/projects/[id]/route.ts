import { respond } from "@/modules/dashboard/server";

export async function GET(
  _request: Request,
  { params }: RouteContext<"/api/v1/projects/[id]">,
) {
  const { id } = await params;
  return respond((service) => service.project(id));
}
