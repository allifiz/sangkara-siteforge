import { createHash } from "node:crypto";
import {
  previewArtifact,
  previewRendererInput,
  type PreviewRendererInput,
} from "../../contracts/preview";
import type { PreviewRenderer } from "../../contracts/providers";
import { previewStyles } from "./preview-styles";

export type PreviewStorage = {
  readAsset(
    projectId: string,
    key: string,
    signal: AbortSignal,
  ): Promise<Uint8Array | null>;
  /** Store the complete HTML under this digest-derived key. Repeated writes must be idempotent. */
  writeArtifact(
    key: string,
    html: Uint8Array,
    signal: AbortSignal,
  ): Promise<void>;
};

const MIME = {
  "image/png": (bytes: Buffer) =>
    bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) &&
    bytes.toString("ascii", 12, 16) === "IHDR",
  "image/jpeg": (bytes: Buffer) =>
    bytes.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex")) &&
    bytes.subarray(-2).equals(Buffer.from("ffd9", "hex")),
  "image/webp": (bytes: Buffer) =>
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP" &&
    bytes.readUInt32LE(4) === bytes.length - 8 &&
    ["VP8 ", "VP8L", "VP8X"].includes(bytes.toString("ascii", 12, 16)),
  "image/avif": (bytes: Buffer) => {
    const boxSize = bytes.readUInt32BE(0);
    if (
      boxSize < 16 ||
      boxSize > bytes.length ||
      bytes.toString("ascii", 4, 8) !== "ftyp"
    )
      return false;
    if (["avif", "avis"].includes(bytes.toString("ascii", 8, 12))) return true;
    for (let offset = 16; offset + 4 <= boxSize; offset += 4) {
      if (
        ["avif", "avis"].includes(bytes.toString("ascii", offset, offset + 4))
      )
        return true;
    }
    return false;
  },
};
export function matchesRasterMedia(bytes: Buffer, mediaType: string): boolean {
  return (
    bytes.length >= 16 &&
    Object.hasOwn(MIME, mediaType) &&
    MIME[mediaType as keyof typeof MIME](bytes)
  );
}

const MAX_ASSET_BYTES = 5 * 1024 * 1024;
const MAX_TOTAL_BYTES = 20 * 1024 * 1024;
const digest = (data: Uint8Array) =>
  createHash("sha256").update(data).digest("hex");
const escape = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character]!,
  );

async function loadImages(
  input: PreviewRendererInput,
  references: Set<string>,
  storage: PreviewStorage,
  signal: AbortSignal,
) {
  const images = new Map<string, string>();
  let total = 0;
  for (const asset of input.approvedContent.assets) {
    if (!references.has(asset.provenance.id)) continue;
    signal.throwIfAborted();
    const raw = await storage.readAsset(
      input.projectId,
      asset.storageKey,
      signal,
    );
    signal.throwIfAborted();
    if (
      !raw ||
      raw.byteLength < 16 ||
      raw.byteLength > MAX_ASSET_BYTES ||
      total + raw.byteLength > MAX_TOTAL_BYTES
    ) {
      throw new Error("Missing or oversized preview asset");
    }
    const bytes = Buffer.from(raw);
    if (
      digest(bytes) !== asset.sha256 ||
      !matchesRasterMedia(bytes, asset.mediaType)
    ) {
      throw new Error("Invalid preview asset bytes");
    }
    total += bytes.length;
    images.set(
      asset.provenance.id,
      `<figure><img src="data:${asset.mediaType};base64,${bytes.toString("base64")}" alt="${escape(asset.alt)}" decoding="async"></figure>`,
    );
  }
  return images;
}

export function createPreviewRenderer(
  storage: PreviewStorage,
): PreviewRenderer {
  return {
    async render(rawInput, signal) {
      signal.throwIfAborted();
      const input = previewRendererInput.parse(rawInput);
      const {
        specification,
        approvedContent,
        projectId,
        conceptId,
        approvedContentId,
      } = input;
      const { business } = approvedContent;
      const sections = new Map(
        approvedContent.sections.map((section) => [section.id, section]),
      );
      const ordered = specification.sections.map(({ sectionId, layout }) => ({
        ...sections.get(sectionId)!,
        layout,
      }));
      const [cover, ...panels] = ordered;
      const images = await loadImages(
        input,
        new Set(ordered.flatMap((section) => section.assetIds)),
        storage,
        signal,
      );
      const media = (assetIds: string[]) =>
        [...new Set(assetIds)].map((id) => images.get(id)!).join("");
      const copy = (body?: string) => (body ? `<p>${escape(body)}</p>` : "");
      const offerings = (kind: typeof cover.kind) =>
        kind === "offerings" && business.offerings.length
          ? `<ul class="offerings">${business.offerings.map((item) => `<li>${escape(item)}</li>`).join("")}</ul>`
          : "";
      const nav = panels
        .map(
          (section) =>
            `<li><a href="#section-${section.id}">${escape(section.heading)}</a></li>`,
        )
        .join("");
      const navMarkup = nav
        ? `<nav aria-label="Sections"><ul class="expanded">${nav}</ul><details class="collapsed"><summary>Sections</summary><ul>${nav}</ul></details></nav>`
        : "";
      const coverMedia = media(cover.assetIds.slice(0, 1));
      const additionalCoverMedia = media(
        cover.assetIds.filter((id) => id !== cover.assetIds[0]),
      );
      const hero = specification.composition.hero;
      const css = previewStyles(specification);
      const cssHash = createHash("sha256").update(css).digest("base64");
      const panelMarkup = panels
        .map((section) => {
          const figures = media(section.assetIds);
          return `<section id="section-${section.id}" class="panel ${section.layout}${figures ? " has-media" : ""}">
          <div class="section-copy"><h2>${escape(section.heading)}</h2>${copy(section.body)}${offerings(section.kind)}</div>
          ${figures ? `<div class="section-media">${figures}</div>` : ""}
        </section>`;
        })
        .join("");
      const html = Buffer.from(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'sha256-${cssHash}'; base-uri 'none'; form-action 'none'">
<title>${escape(business.name)}</title><style>${css}</style></head>
<body id="top" class="${hero === "split" ? "hero-split" : hero} ${specification.ornaments.join(" ")}">
<header class="masthead frame"><a class="brand" href="#top">${escape(business.name)}</a>${navMarkup}</header>
<main>
  <section class="cover"><div class="cover-inner${hero === "full-bleed" ? "" : " frame"}">
    <div class="cover-copy"><h1>${escape(cover.heading)}</h1>${copy(cover.body)}${offerings(cover.kind)}</div>
    ${coverMedia ? `<div class="cover-media">${coverMedia}</div>` : `<div class="cover-media deco" aria-hidden="true"></div>`}
  </div></section>
  ${additionalCoverMedia || panelMarkup ? `<div class="sections frame">${additionalCoverMedia ? `<div class="panel grid"><div class="section-media">${additionalCoverMedia}</div></div>` : ""}${panelMarkup}</div>` : ""}
</main>
<footer class="footer frame">${escape(business.name)}${business.serviceArea ? ` · ${escape(business.serviceArea)}` : ""}</footer>
</body></html>`);
      const sha256 = digest(html);
      const artifactKey = `previews/${projectId}/${conceptId}/${approvedContentId}/${sha256}.html`;
      signal.throwIfAborted();
      await storage.writeArtifact(artifactKey, html, signal);
      signal.throwIfAborted();
      return previewArtifact.parse({
        projectId,
        conceptId,
        approvedContentId,
        artifactKey,
        sha256,
      });
    },
  };
}
