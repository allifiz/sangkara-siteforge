import type { Analysis, ConceptSet, ProjectSummary } from "./domain";
import type {
  PreviewArtifact,
  PreviewRendererInput,
  PublishedPreview,
} from "./preview";

export type {
  PreviewArtifact,
  PreviewRendererInput,
  PublishedPreview,
} from "./preview";

export interface SiteAnalyzer {
  analyze(
    project: ProjectSummary,
    options: { signal: AbortSignal },
  ): Promise<Analysis>;
}
export interface ConceptGenerator {
  generate(
    analysis: { id: string; result: Analysis },
    project: ProjectSummary,
    signal: AbortSignal,
  ): Promise<ConceptSet>;
}
export interface PreviewRenderer {
  render(
    input: PreviewRendererInput,
    signal: AbortSignal,
  ): Promise<PreviewArtifact>;
}
export interface PreviewPublisher {
  publish(
    artifact: PreviewArtifact,
    options: { idempotencyKey: string; signal: AbortSignal },
  ): Promise<PublishedPreview>;
}
export interface ModelProvider {
  complete(input: {
    system: string;
    untrustedContext: string;
    signal: AbortSignal;
  }): Promise<unknown>;
}
export interface LeadSource {
  get(
    reference: string,
    signal: AbortSignal,
  ): Promise<{ name: string; website?: string } | null>;
}
