import "server-only";
import { isSameOrigin } from "../../server/request-origin";
import { demoEnabled, demoOrigin, demoRpc } from "../mvp/demo";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { createSessionReader } from "@/server/auth/session";
import { getEnv } from "@/server/env";
import { apiErrorCode } from "@/contracts/api";

export type PortalError = z.infer<typeof apiErrorCode>;

export function sameOrigin(request: Request) {
  return isSameOrigin(
    request,
    demoEnabled() ? undefined : process.env.PORTAL_APP_ORIGIN || undefined,
  );
}

function previewOrigin(): string | null {
  if (process.env.PORTAL_PREVIEW_ACCESS_READY !== "true") return null;
  const configured = process.env.PORTAL_PREVIEW_ORIGIN;
  if (!configured || !process.env.PORTAL_APP_ORIGIN) return null;
  const preview = new URL(configured);
  const app = new URL(process.env.PORTAL_APP_ORIGIN);
  if (
    preview.protocol !== "https:" ||
    preview.hostname.endsWith(".invalid") ||
    preview.origin !== configured ||
    preview.hostname === app.hostname
  ) {
    throw new Error("Invalid portal preview configuration");
  }
  return preview.origin;
}

export async function portalCommand(
  projectId: string,
  command: string,
  input: unknown = {},
  key: string | null = null,
): Promise<{ data: unknown } | { error: PortalError }> {
  const actor = await (await createSessionReader()).getUserId();
  if (!actor) return { error: "UNAUTHENTICATED" };
  const env = getEnv();
  const credential = process.env.PORTAL_SUPABASE_SECRET_KEY;
  const demo = demoEnabled();
  if (!demo && (env.mode !== "supabase" || !credential))
    return { error: "INTERNAL" };
  const hours = z.coerce
    .number()
    .int()
    .min(1)
    .max(720)
    .parse(process.env.PORTAL_RELEASE_HOURS ?? "168");
  const client = demo
    ? { rpc: demoRpc() }
    : createClient(
        env.mode === "supabase" ? env.supabaseUrl : "",
        credential ?? "",
        {
          auth: { autoRefreshToken: false, persistSession: false },
          global: {
            fetch: (url, options) =>
              fetch(url, { ...options, cache: "no-store" }),
          },
        },
      );
  const result = await client.rpc("siteforge_portal", {
    p_actor: actor,
    p_project: projectId,
    p_command: command,
    p_input: input,
    p_key: key,
    p_origin: demo ? demoOrigin : previewOrigin(),
    p_release_hours: hours,
    p_decisions: demo || process.env.PORTAL_DECISIONS_ENABLED === "true",
  });

  if (result.error || !result.data) return { error: "INTERNAL" };
  const code = apiErrorCode.safeParse(result.data.error);
  if (code.success) return { error: code.data };
  if (!Object.hasOwn(result.data, "data")) return { error: "INTERNAL" };
  return { data: result.data.data };
}
