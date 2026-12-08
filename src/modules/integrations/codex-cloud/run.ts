import { requireSandboxStaging } from "./sandbox-config";
import { createClient } from "@supabase/supabase-js";
import { setTimeout as sleep } from "node:timers/promises";
import { createMockGenerationWorker } from "./mock-workflow";
import { PostgresGenerationStore } from "./store";

async function main() {
  const mode = process.env.SITEFORGE_CODEX_CLOUD ?? "off";
  if (mode === "off") return;
  if (mode !== "mock" && mode !== "cli")
    throw new Error("Unknown generation worker mode");
  const live = mode === "cli";
  const staging = live ? requireSandboxStaging(process.env) : null;
  if (live && process.env.SITEFORGE_CODEX_LIVE_SANDBOX !== "true")
    throw new Error("Sandbox worker opt-in required");
  const url =
    staging?.supabaseUrl ?? process.env.SITEFORGE_CODEX_MOCK_DATABASE_URL;
  const key = live
    ? process.env.SITEFORGE_CODEX_DATABASE_KEY
    : process.env.SITEFORGE_CODEX_MOCK_DATABASE_KEY;
  const root = process.env.SITEFORGE_CODEX_MOCK_STORAGE;
  if (
    !url ||
    !key ||
    (!live &&
      (!root ||
        !["127.0.0.1", "localhost", "[::1]"].includes(new URL(url).hostname)))
  )
    throw new Error("Invalid generation worker database configuration");

  const client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => {
        const deadline = AbortSignal.timeout(15_000);
        return fetch(input, {
          ...init,
          signal: init?.signal
            ? AbortSignal.any([init.signal, deadline])
            : deadline,
        });
      },
    },
  });
  const globalLimit = Number(process.env.SITEFORGE_CODEX_GLOBAL_LIMIT ?? 1);
  const perProjectLimit = Number(
    process.env.SITEFORGE_CODEX_PROJECT_LIMIT ?? 1,
  );
  const store = new PostgresGenerationStore(client);
  const limits = { globalLimit, perProjectLimit };
  const drain = live
    ? (await import("./sandbox-runner")).createSandboxWorker(
        store,
        process.env,
        limits,
      )
    : createMockGenerationWorker(store, root!, limits);
  const stop = new AbortController();
  process.once("SIGINT", () => stop.abort());
  process.once("SIGTERM", () => stop.abort());

  async function poll() {
    while (!stop.signal.aborted) {
      try {
        if (await drain(stop.signal)) continue;
      } catch {
        if (!stop.signal.aborted)
          console.error("Generation poll failed. Durable leases will recover.");
      }
      await sleep(1000, undefined, { signal: stop.signal }).catch(
        () => undefined,
      );
    }
  }
  await Promise.all(Array.from({ length: globalLimit }, poll));
}

void main().catch(() => {
  console.error("Generation worker configuration rejected.");
  process.exitCode = 1;
});
