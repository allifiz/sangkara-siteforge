import { mkdir, readFile, writeFile, link, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { isAbsolute, join, dirname } from "node:path";
import type { GenerationAttempt } from "../../../contracts/generation";
import { digest } from "../static-artifact";
import { mockCodexCloudProvider } from "./index";
import type { GenerationAssetAccess } from "./context";
import { createGenerationWorker } from "./worker";
import type { PostgresGenerationStore } from "./store";

export const mockGenerationSandbox = {
  repository: "siteforge-fixtures/generation",
  baseCommit: "a".repeat(40),
  sourceRoot: "website",
};

export function createMockGenerationWorker(
  store: PostgresGenerationStore,
  directory: string,
  limits?: Parameters<typeof createGenerationWorker>[1],
  authorizeAssets: GenerationAssetAccess = {
    async authorization() {
      return null;
    },
    async read() {
      return null;
    },
  },
) {
  if (!isAbsolute(directory))
    throw new Error("Expected an absolute private fixture directory");

  // Create immutable files through an atomic link. A retry may reuse identical fixture bytes.
  async function persist(key: string, bytes: Uint8Array, signal: AbortSignal) {
    signal.throwIfAborted();
    const target = join(directory, key);
    const temporary = `${target}.${randomUUID()}.tmp`;
    await mkdir(dirname(target), { recursive: true, mode: 0o700 });
    try {
      await writeFile(temporary, bytes, { mode: 0o600, flag: "wx", signal });
      signal.throwIfAborted();
      try {
        await link(temporary, target);
      } catch (error) {
        if (
          (error as NodeJS.ErrnoException).code !== "EEXIST" ||
          !Buffer.from(bytes).equals(await readFile(target, { signal }))
        )
          throw error;
      }
    } finally {
      await rm(temporary, { force: true });
    }
  }
  return createGenerationWorker(
    {
      store,
      sandbox: () => mockGenerationSandbox,
      repository: {
        async branchHead() {
          return null;
        },
        async verify({ attempt }: { attempt: GenerationAttempt }) {
          return {
            repository: attempt.repository,
            name: attempt.branch,
            baseCommit: attempt.baseCommit,
            commit: digest(attempt.branch).slice(0, 40),
            verifiedAt: new Date().toISOString(),
          };
        },
      },
      authorizeAssets,
      async materialize(context, signal) {
        const key = `${context.prefix}/manifest`;
        for (const asset of context.assets)
          await persist(
            `${context.prefix}/assets/${asset.assetId}`,
            asset.bytes,
            signal,
          );
        await persist(
          key,
          Buffer.from(JSON.stringify(context.manifest)),
          signal,
        );
        return key;
      },
      provider: () => mockCodexCloudProvider,
      validator: {
        async validate({ attempt, projectId, source, artifactPrefix, signal }) {
          const bytes = Buffer.from(
            '<!doctype html><html lang="en"><title>SiteForge fixture</title><h1>SiteForge fixture</h1></html>',
          );
          const key = `${artifactPrefix}/index.html`;
          await persist(key, bytes, signal);
          const stored = await readFile(join(directory, key), { signal });
          if (!bytes.equals(stored))
            throw new Error("Fixture artifact bytes changed");
          return {
            id: attempt.id,
            attemptId: attempt.id,
            projectId,
            source,
            sha256: digest(stored),
            validation: {
              runId: attempt.id,
              policyVersion: "fixture-only-v1",
              checkedAt: source.verifiedAt,
              security: "passed",
              build: "passed",
              responsive: "passed",
            },
          };
        },
      },
    },
    limits,
  );
}
