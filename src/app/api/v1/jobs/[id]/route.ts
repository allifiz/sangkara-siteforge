import { respond } from "@/modules/dashboard/server";

export async function GET(
  _request: Request,
  { params }: RouteContext<"/api/v1/jobs/[id]">,
) {
  const { id } = await params;
  return respond((service) => service.job(id));
}
