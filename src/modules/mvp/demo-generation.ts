import "server-only";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createMockGenerationWorker,
  mockGenerationSandbox,
} from "../integrations/codex-cloud/mock-workflow";
import { PostgresGenerationStore } from "../integrations/codex-cloud/store";
import { demoAsset, demoEnabled, demoImage, demoRpc, demoStaff } from "./demo";

export const durableDemoGenerationEnabled = () =>
  demoEnabled() && process.env.SITEFORGE_CODEX_CLOUD === "mock";

export const demoGenerationStore = new PostgresGenerationStore({
  rpc: demoRpc(),
});
export { mockGenerationSandbox };

const runtime = globalThis as typeof globalThis & {
  siteforgeGenerationDirectory?: Promise<string>;
};

export async function drainDemoGeneration() {
  if (!durableDemoGenerationEnabled()) return;
  const directory = await (runtime.siteforgeGenerationDirectory ??= mkdtemp(
    join(tmpdir(), "siteforge-generation-"),
  ));
  const worker = createMockGenerationWorker(
    demoGenerationStore,
    directory,
    undefined,
    {
      async authorization(projectId, assetId, signal) {
        signal.throwIfAborted();
        const asset = await demoAsset(projectId);
        if (asset.provenance.id !== assetId) return null;
        return {
          projectId,
          assetId,
          sha256: asset.sha256,
          revision: 1,
          state: "active",
          allowedUses: ["preview-image"],
          permissionReference: asset.permissionReference,
          approvedBy: demoStaff,
          approvedAt: "2026-01-01T00:00:00Z",
          expiresAt: null,
        };
      },
      async read(projectId, key, signal) {
        signal.throwIfAborted();
        return key === `assets/${projectId}/hospitality.png`
          ? demoImage()
          : null;
      },
    },
  );
  const signal = AbortSignal.timeout(20_000);
  for (let index = 0; index < 12; index += 1) {
    if (!(await worker(signal))) break;
  }
}
