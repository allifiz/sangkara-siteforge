import type { ApiResult } from "@/contracts/api";

export function GET() {
  return Response.json({ data: { status: "ok" } } satisfies ApiResult<{
    status: "ok";
  }>);
}
