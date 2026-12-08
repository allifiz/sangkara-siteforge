import { z } from "zod";

const schema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("mock") }),
  z.object({
    mode: z.literal("supabase"),
    supabaseUrl: z.url({ protocol: /^https?$/ }),
    supabasePublishableKey: z
      .string()
      .trim()
      .regex(/^sb_publishable_[A-Za-z0-9_-]+$/),
  }),
]);

export function parseEnv(input: Record<string, string | undefined>) {
  const result = schema.safeParse({
    mode: input.SITEFORGE_MODE ?? "mock",
    supabaseUrl: input.SUPABASE_URL,
    supabasePublishableKey: input.SUPABASE_PUBLISHABLE_KEY,
  });
  if (!result.success) {
    const fields = result.error.issues.map(
      (issue) => issue.path.join(".") || "configuration",
    );
    throw new Error(`Invalid SiteForge environment: ${fields.join(", ")}`);
  }
  return result.data;
}
