import "server-only";
import { demoEnabled, demoRpc } from "../mvp/demo";
import { createClient } from "@supabase/supabase-js";
import { getEnv } from "@/server/env";
import { PostgresJobQueue } from "./queue";
import { createPreviewPublisher } from "./configured-providers";
import type { ArtifactReader } from "./static-artifact";
import { runNextPublication, type VerifyPermission } from "./worker";

export function createJobQueue() {
  if (demoEnabled()) return new PostgresJobQueue({ rpc: demoRpc() });
  const env = getEnv();
  const key = process.env.SITEFORGE_QUEUE_SERVICE_KEY;
  if (env.mode !== "supabase" || !key)
    throw new Error("Durable queue unavailable");
  return new PostgresJobQueue(
    createClient(env.supabaseUrl, key, {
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
    }),
  );
}

export function runConfiguredPublication(options: {
  readArtifact: ArtifactReader;
  verifyPermission: VerifyPermission;
  allowExternalPublication?: boolean;
  signal: AbortSignal;
}) {
  const queue = createJobQueue();
  return runNextPublication(
    queue,
    (lease) =>
      createPreviewPublisher(
        options.readArtifact,
        {
          reserveDeployment: (operation) =>
            queue.reserveDeployment(lease, operation),
        },
        options,
      ),
    options.verifyPermission,
    options.signal,
  );
}
