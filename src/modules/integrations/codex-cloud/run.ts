import { createClient } from "@supabase/supabase-js";
import { setTimeout as sleep } from "node:timers/promises";
import { createMockGenerationWorker } from "./mock-workflow";
import { PostgresGenerationStore } from "./store";

async function main() {
  const mode = process.env.SITEFORGE_CODEX_CLOUD ?? "off";
  if (mode === "off") return;
  if (mode !== "mock")
    throw new Error("Live Codex Cloud worker composition is disabled");

  const url = process.env.SITEFORGE_CODEX_MOCK_DATABASE_URL;
  const key = process.env.SITEFORGE_CODEX_MOCK_DATABASE_KEY;
  const root = process.env.SITEFORGE_CODEX_MOCK_STORAGE;
  if (
    !url ||
    !key ||
    !root ||
    !["127.0.0.1", "localhost", "[::1]"].includes(new URL(url).hostname)
  )
    throw new Error(
      "Mock generation requires a loopback fixture database and private storage",
    );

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
  const drain = createMockGenerationWorker(
    new PostgresGenerationStore(client),
    root,
    { globalLimit, perProjectLimit },
  );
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
