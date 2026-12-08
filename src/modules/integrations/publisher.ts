import type { PreviewPublisher } from "../../contracts/providers";
import { previewArtifact } from "../../contracts/preview";
import type { PreviewArchive } from "./github";
import {
  publicationOperation,
  readStaticArtifact,
  type ArtifactReader,
} from "./static-artifact";
import type { VercelPreviewDeployment } from "./vercel";

export class StaticPreviewPublisher implements PreviewPublisher {
  constructor(
    private readonly read: ArtifactReader,
    private readonly archive: PreviewArchive,
    private readonly deployment: Pick<VercelPreviewDeployment, "deploy">,
  ) {}

  async publish(
    input: Parameters<PreviewPublisher["publish"]>[0],
    { signal }: Parameters<PreviewPublisher["publish"]>[1],
  ) {
    const artifact = previewArtifact.parse(input);
    const operation = publicationOperation(artifact);
    const files = await readStaticArtifact(artifact, this.read, signal);
    await this.archive.archive(operation, files, signal);
    return this.deployment.deploy(operation, files, signal);
  }
}

export class MockPreviewPublisher implements PreviewPublisher {
  async publish(
    input: Parameters<PreviewPublisher["publish"]>[0],
    { signal }: Parameters<PreviewPublisher["publish"]>[1],
  ) {
    signal.throwIfAborted();
    const operation = publicationOperation(previewArtifact.parse(input));
    return {
      deploymentId: `mock-${operation}`,
      url: `https://preview.example.invalid/${operation}`,
    };
  }
}
