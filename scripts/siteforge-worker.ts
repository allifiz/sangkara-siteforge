import { createClient } from "@supabase/supabase-js";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { createWorker } from "../src/modules/mvp/worker";
import { parseEnv } from "../src/server/env-schema";
import { NineRouter } from "../src/modules/integrations/read-providers";
import { ProviderHttp } from "../src/modules/integrations/http";

const env = parseEnv(process.env);
const key = process.env.SITEFORGE_QUEUE_SERVICE_KEY;
const root = process.env.SITEFORGE_WORKER_STORAGE;
if (env.mode !== "supabase" || !key || !root) {
  throw new Error(
    "Worker requires Supabase mode, SITEFORGE_QUEUE_SERVICE_KEY, and SITEFORGE_WORKER_STORAGE.",
  );
}
const destination = resolve(root);
const client = createClient(env.supabaseUrl, key, {
  auth: { persistSession: false, autoRefreshToken: false },
  global: {
    fetch(input, init) {
      const timeout = AbortSignal.timeout(15_000);
      return fetch(input, {
        ...init,
        signal: init?.signal
          ? AbortSignal.any([init.signal, timeout])
          : timeout,
      });
    },
  },
});

function storagePath(key: string) {
  if (
    !key
      .split("/")
      .every((segment) => /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(segment))
  ) {
    throw new Error("Invalid worker storage key");
  }
  return resolve(destination, key);
}

const {
  SITEFORGE_9ROUTER_BASE: base,
  SITEFORGE_9ROUTER_KEY: modelKey,
  SITEFORGE_9ROUTER_MODEL: model,
} = process.env;
const next = createWorker(
  client,
  {
    async readAsset(projectId, key, signal) {
      if (!key.startsWith(`assets/${projectId}/`)) return null;
      return readFile(storagePath(key), { signal });
    },
    readArtifact(key, signal) {
      if (!key.startsWith("previews/")) throw new Error("Invalid preview key");
      return readFile(storagePath(key), { signal });
    },
    async writeArtifact(key, data, signal) {
      if (!key.startsWith("previews/")) throw new Error("Invalid preview key");
      const target = storagePath(key);
      const temporary = `${target}.${randomUUID()}.tmp`;
      await mkdir(dirname(target), { recursive: true });
      try {
        await writeFile(temporary, data, { flag: "wx", mode: 0o600, signal });
        signal.throwIfAborted();
        await rename(temporary, target);
      } finally {
        await rm(temporary, { force: true });
      }
    },
  },
  {
    model:
      base && modelKey && model
        ? new NineRouter(base, model, new ProviderHttp(modelKey))
        : undefined,
  },
);

const controller = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.once(signal, () => controller.abort());

async function main() {
  while (!controller.signal.aborted) {
    try {
      if (await next(controller.signal)) continue;
    } catch {
      if (!controller.signal.aborted)
        console.error("Worker poll failed. Durable leases will recover.");
    }
    await sleep(1000, undefined, { signal: controller.signal }).catch(
      () => undefined,
    );
  }
}
void main();
