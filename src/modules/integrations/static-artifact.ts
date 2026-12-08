import { createHash } from "node:crypto";
import { z } from "zod";
import { ProviderError } from "./http";
import type { PreviewArtifact } from "../../contracts/preview";

const bundle = z.strictObject({
  files: z
    .array(
      z.strictObject({
        path: z
          .string()
          .max(256)
          .regex(
            /^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(html|css|png|jpg|jpeg|avif|webp)$/,
          ),
        base64: z.base64(),
      }),
    )
    .min(1)
    .max(150),
});

export type StaticFile = z.infer<typeof bundle>["files"][number];
export type ArtifactReader = (
  key: string,
  signal: AbortSignal,
) => Promise<Uint8Array>;

export function digest(bytes: Uint8Array | string) {
  return createHash("sha256").update(bytes).digest("hex");
}

export async function readStaticArtifact(
  artifact: PreviewArtifact,
  read: ArtifactReader,
  signal: AbortSignal,
) {
  const bytes = await read(artifact.artifactKey, signal);
  if (bytes.byteLength > 8_000_000 || digest(bytes) !== artifact.sha256) {
    throw new ProviderError("INVALID_ARTIFACT", false);
  }

  let input: unknown;
  try {
    input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new ProviderError("INVALID_ARTIFACT", false);
  }
  const parsed = bundle.safeParse(input);
  if (!parsed.success) throw new ProviderError("INVALID_ARTIFACT", false);
  const { files } = parsed.data;
  const names = new Set(files.map(({ path }) => path.toLowerCase()));
  if (
    names.size !== files.length ||
    !files.some(({ path }) => path === "index.html")
  ) {
    throw new ProviderError("INVALID_ARTIFACT", false);
  }
  return files;
}

export function publicationOperation(artifact: PreviewArtifact) {
  return digest(
    JSON.stringify([
      "siteforge-publication-v1",
      artifact.projectId,
      artifact.conceptId,
      artifact.approvedContentId,
      artifact.sha256,
    ]),
  );
}
