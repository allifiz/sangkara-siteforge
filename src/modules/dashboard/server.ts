import "server-only";
import { demoActor, demoEnabled } from "../mvp/demo";
import { demoDashboard } from "../mvp/demo-dashboard";
import { createSessionReader } from "../../server/auth/session";
import { getEnv } from "../../server/env";
import { createFixtureWorkspace } from "./fixtures";
import { dashboardService, DashboardError } from "./service";
import { dashboardClient, supabaseStore } from "./supabase";

const fixtures = createFixtureWorkspace(
  process.env.SITEFORGE_DASHBOARD_FIXTURES !== "empty",
);

export function dashboardFixturesEnabled() {
  return (
    getEnv().mode === "mock" &&
    ["sample", "empty"].includes(process.env.SITEFORGE_DASHBOARD_FIXTURES ?? "")
  );
}

async function createService() {
  if (demoEnabled()) {
    const actor = await demoActor();
    return dashboardService(
      { getUserId: async () => actor },
      demoDashboard(actor),
    );
  }
  if (dashboardFixturesEnabled()) {
    return dashboardService(
      { getUserId: async () => fixtures.staffId },
      fixtures.store(fixtures.staffId),
    );
  }
  const session = await createSessionReader();
  if (getEnv().mode === "mock")
    return dashboardService(session, fixtures.store(null));
  return dashboardService(session, supabaseStore(await dashboardClient()));
}

export async function respond<T>(
  run: (service: Awaited<ReturnType<typeof createService>>) => Promise<T>,
  status = 200,
) {
  const headers = { "Cache-Control": "no-store" };
  try {
    return Response.json(
      { data: await run(await createService()) },
      { status, headers },
    );
  } catch (cause) {
    const error =
      cause instanceof DashboardError ? cause : new DashboardError("INTERNAL");
    return Response.json(
      {
        error: {
          code: error.code,
          message: error.message,
          requestId: crypto.randomUUID(),
        },
      },
      {
        status: error.status,
        headers,
      },
    );
  }
}

export function requestOrigin(request: Request) {
  const host = request.headers.get("host");
  if (!host || !/^(?:[a-z0-9._-]+|\[[a-f0-9:]+\])(?::[0-9]+)?$/i.test(host)) {
    throw new DashboardError("FORBIDDEN");
  }
  return new URL(`${new URL(request.url).protocol}//${host}`).origin;
}

export function checkOrigin(request: Request) {
  const origin = requestOrigin(request);
  const fetchSite = request.headers.get("sec-fetch-site");
  if (
    request.headers.get("origin") !== origin ||
    (fetchSite !== null && fetchSite !== "same-origin")
  ) {
    throw new DashboardError("FORBIDDEN");
  }
  return origin;
}

export async function readProjectBody(request: Request) {
  if (
    request.headers.get("content-type")?.split(";")[0].trim() !==
      "application/json" ||
    !request.body
  ) {
    throw new DashboardError("INVALID_INPUT");
  }
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let length = 0;
  let body = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > 65536) {
        await reader.cancel();
        throw new DashboardError("INVALID_INPUT");
      }
      body += decoder.decode(value, { stream: true });
    }
    return JSON.parse(body + decoder.decode()) as unknown;
  } catch {
    throw new DashboardError("INVALID_INPUT");
  } finally {
    reader.releaseLock();
  }
}
