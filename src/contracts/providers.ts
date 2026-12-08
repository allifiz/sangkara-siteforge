import type { Analysis, Concept, ProjectSummary } from "./domain";

export interface SiteAnalyzer {
  analyze(
    project: ProjectSummary,
    options: { signal: AbortSignal },
  ): Promise<Analysis>;
}
export interface ConceptGenerator {
  generate(
    analysis: Analysis,
    project: ProjectSummary,
    signal: AbortSignal,
  ): Promise<[Concept, Concept, Concept]>;
}
export interface PreviewArtifact {
  projectId: string;
  conceptId: string;
  artifactKey: string;
  sha256: string;
}
export interface PreviewRenderer {
  render(concept: Concept, signal: AbortSignal): Promise<PreviewArtifact>;
}
export interface PreviewPublisher {
  publish(
    artifact: PreviewArtifact,
    options: { idempotencyKey: string; signal: AbortSignal },
  ): Promise<{ deploymentId: string; url: string }>;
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
