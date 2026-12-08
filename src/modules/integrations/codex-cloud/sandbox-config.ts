import { z } from "zod";
import { id } from "../../../contracts/primitives";
import { generationAttempt, gitCommit } from "../../../contracts/generation";
import { parseEnv } from "../../../server/env-schema";
import { generationSourceRoot } from "./store";

type Env = Record<string, string | undefined>;
const assignment = z.strictObject({
  projectId: id,
  repository: generationAttempt.shape.repository.refine(
    (name) => !name.toLowerCase().endsWith("/sangkara-siteforge"),
  ),
  baseCommit: gitCommit,
  sourceRoot: generationSourceRoot.refine(
    (root) => !root.startsWith("siteforge-context"),
  ),
});

export function readSandboxAssignment(env: Env) {
  const parsed = assignment.safeParse({
    projectId: env.SITEFORGE_CODEX_SANDBOX_PROJECT_ID,
    repository: env.SITEFORGE_CODEX_SANDBOX_REPOSITORY,
    baseCommit: env.SITEFORGE_CODEX_SANDBOX_BASE_COMMIT,
    sourceRoot: env.SITEFORGE_CODEX_SANDBOX_SOURCE_ROOT,
  });
  if (!parsed.success) throw new Error("Invalid Codex sandbox assignment");
  return parsed.data;
}

export function requireSandboxStaging(env: Env) {
  if (
    env.SITEFORGE_DEPLOYMENT !== "staging" ||
    env.VERCEL_ENV === "production" ||
    env.SITEFORGE_MODE !== "supabase"
  )
    throw new Error("Codex sandbox requires Supabase staging");
  const parsed = parseEnv(env);
  if (parsed.mode !== "supabase")
    throw new Error("Codex sandbox requires Supabase staging");
  return parsed;
}
