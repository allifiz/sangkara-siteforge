import { z } from "zod";
import { getEnv } from "@/server/env";
import { checkOrigin, readProjectBody } from "@/modules/dashboard/server";
import { dashboardClient } from "@/modules/dashboard/supabase";
import { DashboardError } from "@/modules/dashboard/service";

export async function POST(request: Request) {
  try {
    const origin = checkOrigin(request);
    if (getEnv().mode !== "supabase") throw new DashboardError("FORBIDDEN");
    const { email } = z
      .object({ email: z.email().max(254) })
      .parse(await readProjectBody(request));
    const client = await dashboardClient();
    const { error } = await client.auth.signInWithOtp({
      email,
      options: {
        shouldCreateUser: false,
        emailRedirectTo: new URL("/dashboard/auth/callback", origin).href,
      },
    });
    if (error?.status === 429)
      return Response.json(
        { message: "Wait a moment before requesting another link." },
        { status: 429 },
      );
    if (error && (error.status ?? 500) >= 500) throw error;
    return Response.json({ sent: true });
  } catch (error) {
    if (error instanceof DashboardError)
      return Response.json(
        { message: error.message },
        { status: error.status },
      );
    if (error instanceof z.ZodError)
      return Response.json(
        { message: "Enter a valid email address." },
        { status: 400 },
      );
    return Response.json(
      { message: "Could not request a sign-in link. Try again." },
      { status: 500 },
    );
  }
}
