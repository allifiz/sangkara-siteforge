import "server-only";
import { demoActor, demoEnabled } from "../../modules/mvp/demo";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getEnv } from "../env";

export interface SessionReader {
  getUserId(): Promise<string | null>;
}

const anonymousSession: SessionReader = {
  async getUserId() {
    return null;
  },
};

export async function createSessionReader(): Promise<SessionReader> {
  const env = getEnv();
  if (demoEnabled()) return { getUserId: demoActor };
  if (env.mode === "mock") return anonymousSession;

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
    async getUserId() {
      const { data, error } = await client.auth.getUser();
      return error ? null : (data.user?.id ?? null);
    },
  };
}
