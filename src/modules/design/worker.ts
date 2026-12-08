import { conceptSet } from "../../contracts/design";
import type { Analysis, ProjectSummary } from "../../contracts/domain";
import {
  enqueueJob,
  jobResult,
  type EnqueueJob,
  type JobResult,
} from "../../contracts/jobs";
import {
  previewRendererInput,
  type PreviewRendererInput,
} from "../../contracts/preview";
import type {
  ConceptGenerator,
  PreviewRenderer,
} from "../../contracts/providers";

type Dependencies = {
  generator: ConceptGenerator;
  renderer: PreviewRenderer;
  loadAnalysis(
    projectId: string,
    analysisId: string,
    signal: AbortSignal,
  ): Promise<{
    project: ProjectSummary;
    analysis: { id: string; result: Analysis };
  } | null>;
  // Resolve and validate the immutable snapshot and concept within this project.
  loadPreviewInput(
    projectId: string,
    conceptId: string,
    approvedContentId: string,
    signal: AbortSignal,
  ): Promise<PreviewRendererInput | null>;
};

export function createDesignJobHandler(deps: Dependencies) {
  return async (
    request: EnqueueJob,
    signal: AbortSignal,
  ): Promise<JobResult> => {
    signal.throwIfAborted();
    const { projectId, payload } = enqueueJob.parse(request);
    if (payload.kind === "generate_concepts") {
      const source = await deps.loadAnalysis(
        projectId,
        payload.analysisId,
        signal,
      );
      signal.throwIfAborted();
      if (
        !source ||
        source.project.id !== projectId ||
        source.analysis.id !== payload.analysisId
      ) {
        throw new Error("Design analysis unavailable");
      }
      const concepts = conceptSet.parse(
        await deps.generator.generate(source.analysis, source.project, signal),
      );
      signal.throwIfAborted();
      if (
        concepts.some(
          (item) =>
            item.projectId !== projectId ||
            item.analysisId !== payload.analysisId,
        )
      ) {
        throw new Error("Design result does not match job");
      }
      return { kind: payload.kind, concepts };
    }
    if (payload.kind === "render_preview") {
      const { conceptId, approvedContentId } = payload;
      const matches = (
        value: Pick<
          PreviewRendererInput,
          "projectId" | "conceptId" | "approvedContentId"
        >,
      ) =>
        value.projectId === projectId &&
        value.conceptId === conceptId &&
        value.approvedContentId === approvedContentId;
      const source = await deps.loadPreviewInput(
        projectId,
        conceptId,
        approvedContentId,
        signal,
      );
      signal.throwIfAborted();
      if (!source || !matches(source))
        throw new Error("Preview input unavailable");
      const artifact = await deps.renderer.render(
        previewRendererInput.parse(source),
        signal,
      );
      signal.throwIfAborted();
      if (!matches(artifact))
        throw new Error("Preview result does not match job");
      return jobResult.parse({ kind: payload.kind, artifact });
    }
    throw new Error("Unsupported design job");
  };
}
