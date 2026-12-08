import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { analysis, projectSummary } from "../../contracts/domain";
import { id } from "../../contracts/primitives";
import { previewRendererInput } from "../../contracts/preview";
import type { ModelProvider, SiteAnalyzer } from "../../contracts/providers";
import { createSiteAnalyzer, runAnalysisJob } from "../crawler";
import {
  createConceptGenerator,
  createDesignJobHandler,
  createPreviewRenderer,
  deterministicModel,
  type PreviewStorage,
} from "../design";
import { MockPreviewPublisher } from "../integrations/publisher";
import { PostgresJobQueue, QueueError } from "../integrations/queue";
import { runPublication } from "../integrations/worker";
import { digest, type ArtifactReader } from "../integrations/static-artifact";

const project = projectSummary
  .extend({ createdAt: z.iso.datetime({ offset: true }) })
  .transform((value) => ({
    ...value,
    createdAt: new Date(value.createdAt).toISOString(),
  }));

export function createWorker(
  client: Pick<SupabaseClient, "rpc">,
  storage: PreviewStorage & { readArtifact: ArtifactReader },
  options: { analyzer?: SiteAnalyzer; model?: ModelProvider } = {},
) {
  const queue = new PostgresJobQueue(client);
  async function source(projectId: string, signal: AbortSignal, filters = {}) {
    signal.throwIfAborted();
    const result = await client.rpc("siteforge_worker_source", {
      p_project: projectId,
      ...filters,
    });
    signal.throwIfAborted();
    if (result.error) throw new Error("Worker input unavailable");
    return result.data;
  }

  const analyzer = options.analyzer ?? createSiteAnalyzer();
  const design = createDesignJobHandler({
    generator: createConceptGenerator(options.model ?? deterministicModel),
    renderer: createPreviewRenderer(storage),
    async loadAnalysis(projectId, analysisId, signal) {
      return z
        .object({ project, analysis: z.object({ id, result: analysis }) })
        .nullable()
        .parse(await source(projectId, signal, { p_analysis: analysisId }));
    },
    async loadPreviewInput(projectId, conceptId, approvedContentId, signal) {
      return previewRendererInput.nullable().parse(
        await source(projectId, signal, {
          p_concept: conceptId,
          p_snapshot: approvedContentId,
        }),
      );
    },
  });

  return async function runNext(signal: AbortSignal) {
    signal.throwIfAborted();
    const lease = await queue.claim(
      ["analyze", "generate_concepts", "render_preview", "publish_preview"],
      120,
    );
    if (!lease) return false;
    const deadline = AbortSignal.any([
      signal,
      AbortSignal.timeout(
        Math.max(0, Date.parse(lease.expiresAt) - Date.now()),
      ),
    ]);
    try {
      switch (lease.request.payload.kind) {
        case "analyze":
          await runAnalysisJob(
            lease,
            {
              queue,
              analyzer,
              loadProject: async (projectId, signal) =>
                z.object({ project }).parse(await source(projectId, signal))
                  .project,
            },
            deadline,
          );
          break;
        case "publish_preview":
          await runPublication(
            queue,
            lease,
            {
              async publish(artifact, options) {
                const bytes = await storage.readArtifact(
                  artifact.artifactKey,
                  options.signal,
                );
                if (digest(bytes) !== artifact.sha256)
                  throw new Error("Artifact digest mismatch");
                return new MockPreviewPublisher().publish(artifact, options);
              },
            },
            async ({ artifact, approvedContent, signal }) => {
              for (const asset of approvedContent.assets) {
                const bytes = await storage.readAsset(
                  artifact.projectId,
                  asset.storageKey,
                  signal,
                );
                if (
                  !bytes ||
                  createHash("sha256").update(bytes).digest("hex") !==
                    asset.sha256
                )
                  return false;
              }
              return true;
            },
            deadline,
          );
          break;
        default: {
          let result;
          try {
            result = await design(lease.request, deadline);
          } catch {
            await queue.fail(lease, {
              code: "DESIGN_JOB_FAILED",
              retryable: true,
            });
            break;
          }
          await queue.complete(lease, result);
        }
      }
    } catch (error) {
      if (!(error instanceof QueueError && error.code === "LEASE_LOST"))
        throw error;
    }
    return true;
  };
}
