import "server-only";
import { demoActor, demoEnabled, demoRpc, drainDemoJobs } from "../mvp/demo";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { createSessionReader } from "../../server/auth/session";
import { getEnv } from "../../server/env";
import type { AnalysisEnqueueDependencies } from "./enqueue";

export async function connectAnalysisEnqueue(): Promise<AnalysisEnqueueDependencies> {
  const env = getEnv();
  if (demoEnabled()) {
    const actor = await demoActor();
    return {
      getUserId: async () => actor,
      async enqueueCurrentSource(projectId, key) {
        const { data, error } = await demoRpc(actor)("enqueue_site_analysis", {
          requested_project_id: projectId,
          requested_key: key,
        });
        if (error?.code === "P0002") return { kind: "missing" };
        if (error?.code === "23505") return { kind: "conflict" };
        if (error) throw new Error("Analysis enqueue failed");
        await drainDemoJobs();
        return { kind: "queued", jobId: data };
      },
    };
  }
  if (env.mode === "mock") {
    return {
      async getUserId() {
        return null;
      },
      async enqueueCurrentSource() {
        return { kind: "missing" };
      },
    };
  }
  const session = await createSessionReader();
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
  return {
    getUserId: () => session.getUserId(),
    async enqueueCurrentSource(projectId, key) {
      const { data, error } = await client.rpc("enqueue_site_analysis", {
        requested_project_id: projectId,
        requested_key: key,
      });
      if (!error) return { kind: "queued", jobId: data };
      if (error.code === "P0002") return { kind: "missing" };
      if (error.code === "23505") return { kind: "conflict" };
      throw new Error("Analysis enqueue failed");
    },
  };
}
