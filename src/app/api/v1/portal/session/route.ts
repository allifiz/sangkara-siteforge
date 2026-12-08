import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { id } from "@/contracts/domain";
import { getEnv } from "@/server/env";

// Invitations may link here with a Supabase invite token hash and a project UUID.
export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const project = id.safeParse(query.get("project"));
  const token = query.get("token_hash");
  const env = getEnv();
  const origin = process.env.PORTAL_APP_ORIGIN ?? new URL(request.url).origin;
  const headers = {
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
  };
  const failed = () =>
    NextResponse.redirect(new URL("/portal?invite=invalid", origin), {
      headers,
    });
  if (
    env.mode !== "supabase" ||
    !project.success ||
    !token ||
    !/^[a-zA-Z0-9_-]{16,256}$/.test(token)
  )
    return failed();
  const jar = await cookies();
  const client = createServerClient(
    env.supabaseUrl,
    env.supabasePublishableKey,
    {
      cookies: {
        getAll: () => jar.getAll(),
        setAll: (updates) => {
          for (const { name, value, options } of updates)
            jar.set(name, value, options);
        },
      },
    },
  );
  const { error } = await client.auth.verifyOtp({
    token_hash: token,
    type: "invite",
  });
  if (error) return failed();
  return NextResponse.redirect(new URL(`/portal/${project.data}`, origin), {
    headers,
  });
}
