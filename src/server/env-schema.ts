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

const deploymentSchema = z.enum(["local", "staging", "production"]);

function deploymentMode(input: Record<string, string | undefined>) {
  const explicit = deploymentSchema.safeParse(
    input.SITEFORGE_DEPLOYMENT ?? "local",
  );
  if (!explicit.success)
    throw new Error("Invalid SiteForge deployment: SITEFORGE_DEPLOYMENT");
  const hosted =
    input.VERCEL === "1" ||
    Boolean(input.VERCEL_ENV || input.VERCEL_TARGET_ENV);
  const requiresDeployment =
    hosted || input.SITEFORGE_REQUIRE_DEPLOYED === "true";
  if (requiresDeployment && explicit.data === "local") {
    throw new Error(
      "Invalid SiteForge deployment: set SITEFORGE_DEPLOYMENT to staging or production",
    );
  }
  if (input.VERCEL_ENV === "production" && explicit.data !== "production") {
    throw new Error(
      "Invalid SiteForge deployment: production hosting requires production mode",
    );
  }
  return explicit.data;
}

function validateDeployment(input: Record<string, string | undefined>) {
  const deployment = deploymentMode(input);
  if (deployment === "local") return deployment;
  const rejected: string[] = [];
  if (input.SITEFORGE_MODE !== "supabase") rejected.push("SITEFORGE_MODE");
  if (input.SITEFORGE_LOCAL_DEMO && input.SITEFORGE_LOCAL_DEMO !== "false")
    rejected.push("SITEFORGE_LOCAL_DEMO");
  if (input.SITEFORGE_DASHBOARD_FIXTURES)
    rejected.push("SITEFORGE_DASHBOARD_FIXTURES");
  if (
    input.PORTAL_DECISIONS_ENABLED &&
    input.PORTAL_DECISIONS_ENABLED !== "false"
  )
    rejected.push("PORTAL_DECISIONS_ENABLED");
  // The current publisher has no independently authorized serving origin.
  if (
    input.PORTAL_PREVIEW_ACCESS_READY &&
    input.PORTAL_PREVIEW_ACCESS_READY !== "false"
  ) {
    rejected.push("PORTAL_PREVIEW_ACCESS_READY");
  }
  for (const name of ["SUPABASE_URL", "PORTAL_APP_ORIGIN"] as const) {
    const value = input[name];
    const url = value && URL.parse(value);
    if (!url || url.protocol !== "https:" || url.origin !== value)
      rejected.push(name);
  }
  if (rejected.length)
    throw new Error(`Invalid SiteForge deployment: ${rejected.join(", ")}`);
  return deployment;
}

export function localDemoEnabled(input: Record<string, string | undefined>) {
  return (
    deploymentMode(input) === "local" &&
    input.SITEFORGE_MODE === "mock" &&
    input.SITEFORGE_LOCAL_DEMO === "true"
  );
}

export function localDashboardFixturesEnabled(
  input: Record<string, string | undefined>,
) {
  return (
    deploymentMode(input) === "local" &&
    (input.SITEFORGE_MODE ?? "mock") === "mock" &&
    ["sample", "empty"].includes(input.SITEFORGE_DASHBOARD_FIXTURES ?? "")
  );
}

export function parseEnv(input: Record<string, string | undefined>) {
  validateDeployment(input);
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
