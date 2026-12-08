import { getEnv } from "@/server/env";
import { dashboardClient } from "@/modules/dashboard/supabase";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  if (getEnv().mode === "supabase" && code) {
    const client = await dashboardClient();
    const { error } = await client.auth.exchangeCodeForSession(code);
    if (!error) return redirect("/dashboard");
  }
  return redirect("/dashboard?signIn=failed");
}

function redirect(location: string) {
  return new Response(null, {
    status: 303,
    headers: { Location: location, "Cache-Control": "no-store" },
  });
}
