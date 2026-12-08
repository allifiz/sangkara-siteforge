import { cookies } from "next/headers";
import { demoCookie, demoEnabled, demoSessionToken } from "@/modules/mvp/demo";

export async function POST(request: Request) {
  const url = new URL(request.url);
  const host = request.headers.get("host") ?? "";
  if (!demoEnabled() || !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host))
    return new Response(null, { status: 404 });
  if (request.headers.get("origin") !== `${url.protocol}//${host}`)
    return new Response(null, { status: 403 });
  const form = await request.formData();
  const role = form.get("role");
  if (role !== "staff" && role !== "client")
    return new Response(null, { status: 400 });
  const project = form.get("project");
  const path =
    typeof project === "string" && /^[a-f0-9-]{36}$/.test(project)
      ? `/portal/${project}`
      : role === "staff"
        ? "/dashboard"
        : "/portal";
  (await cookies()).set(demoCookie, demoSessionToken(role), {
    httpOnly: true,
    sameSite: "strict",
    path: "/",
    maxAge: 3600,
  });
  return new Response(null, {
    status: 303,
    headers: { Location: path, "Cache-Control": "no-store" },
  });
}
