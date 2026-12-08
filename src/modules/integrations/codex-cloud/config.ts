import { isAbsolute } from "node:path";
import { z } from "zod";

export const verifiedCodexVersion = "0.176.0-alpha.39";
const path = z.string().refine(isAbsolute, "Use an absolute worker-owned path");
export const cliConfig = z.strictObject({
  executable: path,
  version: z.string().regex(/^\d+\.\d+\.\d+(?:-[A-Za-z0-9.]+)?$/),
  environmentId: z.string().regex(/^[A-Za-z0-9_-]{1,256}$/),
  workDirectory: path,
  timeoutMs: z.number().int().min(1000).max(3_600_000),
});

export function readCloudConfig(env: Record<string, string | undefined>) {
  const mode = env.SITEFORGE_CODEX_CLOUD ?? "off";
  if (mode === "off") return { mode } as const;
  if (mode === "mock") return { mode } as const;
  if (mode !== "cli") throw new Error("Invalid Codex Cloud mode");
  const parsed = cliConfig.safeParse({
    executable: env.SITEFORGE_CODEX_EXECUTABLE,
    version: env.SITEFORGE_CODEX_VERSION ?? verifiedCodexVersion,
    environmentId: env.SITEFORGE_CODEX_ENVIRONMENT,
    workDirectory: env.SITEFORGE_CODEX_WORK_DIRECTORY,
    timeoutMs: Number(env.SITEFORGE_CODEX_TIMEOUT_MS ?? "1800000"),
  });
  if (!parsed.success)
    throw new Error("Invalid Codex Cloud worker configuration");
  return { mode, config: parsed.data } as const;
}
