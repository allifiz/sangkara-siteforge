import { isAbsolute } from "node:path";
import { z } from "zod";
import { ProviderHttp } from "../http";
import { createCliGenerationProviderFactory } from "./cli";
import { readCloudConfig, verifiedCodexVersion } from "./config";
import { GitHubGenerationRepository } from "./repository";
import { readSandboxAssignment, requireSandboxStaging } from "./sandbox-config";
import { sandboxContextWriter } from "./sandbox-context";
import { sandboxAssets } from "./sandbox-assets";
import { sandboxValidator } from "./sandbox-validator";
import { createGenerationWorker } from "./worker";
import type { PostgresGenerationStore } from "./store";

const paths = z.string().refine(isAbsolute);
const secret = z.string().trim().min(1);
export function createSandboxWorker(
  store: PostgresGenerationStore,
  env: Record<string, string | undefined>,
  limits: Parameters<typeof createGenerationWorker>[1],
) {
  requireSandboxStaging(env);
  if (env.SITEFORGE_CODEX_LIVE_SANDBOX !== "true")
    throw new Error("Sandbox worker opt-in required");
  const config = readCloudConfig(env);
  if (config.mode !== "cli" || config.config.version !== verifiedCodexVersion)
    throw new Error("Reviewed Codex CLI pin required");
  const assignment = readSandboxAssignment(env);
  const local = z
    .object({
      readToken: secret,
      writeToken: secret,
      registry: paths,
      assets: paths,
      output: paths,
      browser: paths,
    })
    .safeParse({
      readToken: env.SITEFORGE_CODEX_GITHUB_READ_TOKEN,
      writeToken: env.SITEFORGE_CODEX_GITHUB_CONTEXT_TOKEN,
      registry: env.SITEFORGE_CODEX_ASSET_REGISTRY,
      assets: env.SITEFORGE_CODEX_ASSET_DIRECTORY,
      output: env.SITEFORGE_CODEX_ARTIFACT_DIRECTORY,
      browser: env.SITEFORGE_CODEX_CHROMIUM,
    });
  if (!local.success || local.data.readToken === local.data.writeToken)
    throw new Error("Invalid sandbox worker storage or credentials");
  const { repository, sourceRoot, baseCommit } = assignment;
  const read = new ProviderHttp(local.data.readToken);
  const launch = createCliGenerationProviderFactory(config.config);
  return createGenerationWorker(
    {
      store,
      sandbox: (projectId) =>
        projectId === assignment.projectId ? assignment : null,
      repository: new GitHubGenerationRepository(read, (name) =>
        name === repository ? sourceRoot : null,
      ),
      materialize: sandboxContextWriter(
        new ProviderHttp(local.data.writeToken),
        repository,
        baseCommit,
      ),
      authorizeAssets: sandboxAssets(local.data.registry, local.data.assets),
      validator: sandboxValidator(
        read,
        repository,
        sourceRoot,
        local.data.output,
        local.data.browser,
      ),
      provider: (prompt) =>
        launch(
          prompt +
            "\n\n" +
            [
              "manifestKey encodes a context branch followed by its immutable commit SHA. Split at the final slash.",
              "Fetch that context branch from origin and confirm its head equals the specified SHA. Read siteforge-context/manifest.json and assets from that commit with git show. If unavailable, stop.",
              "Never merge or cherry-pick the context commit. Start the output branch from the specified base commit.",
              "Output a flat static website with index.html, optional local CSS, and only unchanged approved input images. Use no scripts, inline styles, remote links, forms, or dependencies. Use viewport meta content exactly width=device-width, initial-scale=1.",
              "The only remote operations allowed are reading the sandbox context ref and pushing the assigned output ref.",
            ].join("\n"),
        ),
    },
    limits,
  );
}
