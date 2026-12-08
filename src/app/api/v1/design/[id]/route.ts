import {
  demoActor,
  demoEnabled,
  demoRpc,
  drainDemoJobs,
} from "@/modules/mvp/demo";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import {
  createDesignPost,
  enqueueResponse,
} from "../../../../../modules/design/enqueue";
import { createSessionReader } from "../../../../../server/auth/session";
import { getEnv } from "../../../../../server/env";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return createDesignPost({
    async getUserId() {
      return (await createSessionReader()).getUserId();
    },
    async enqueue(input) {
      if (demoEnabled() && input.payload.kind === "generate_concepts") {
        const { data, error } = await demoRpc(await demoActor())(
          "enqueue_design_concepts",
          {
            p_project_id: input.projectId,
            p_analysis_id: input.payload.analysisId,
            p_idempotency_key: input.idempotencyKey,
          },
        );
        if (error) throw new Error("Design queue unavailable");
        await drainDemoJobs();
        return enqueueResponse.parse(data);
      }
      const env = getEnv();
      if (env.mode !== "supabase" || input.payload.kind !== "generate_concepts")
        throw new Error("Design queue unavailable");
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
      const { data, error } = await client.rpc("enqueue_design_concepts", {
        p_project_id: input.projectId,
        p_analysis_id: input.payload.analysisId,
        p_idempotency_key: input.idempotencyKey,
      });
      if (error) throw new Error("Design queue unavailable");
      return enqueueResponse.parse(data);
    },
  })(request, (await context.params).id);
}
