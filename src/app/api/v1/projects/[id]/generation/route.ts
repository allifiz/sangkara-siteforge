import {
  generationRead,
  generationWrite,
} from "@/modules/dashboard/generation-server";

type Context = RouteContext<"/api/v1/projects/[id]/generation">;

export async function GET(request: Request, { params }: Context) {
  return generationRead(request, (await params).id);
}

export async function POST(request: Request, { params }: Context) {
  return generationWrite(request, (await params).id);
}
