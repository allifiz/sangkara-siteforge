import { describe, expect, it } from "vitest";
import { analysis } from "./analysis";
import { conceptSet, designSpecification } from "./design";
import { jobPayload, jobResult } from "./jobs";
import { previewRendererInput } from "./preview";

const uuid = (suffix: number) =>
  `550e8400-e29b-41d4-a716-${String(suffix).padStart(12, "0")}`;
const projectId = uuid(1);
const analysisId = uuid(2);
const sectionId = uuid(3);
const assetId = uuid(4);
const evidenceId = uuid(5);
const business = {
  name: "Example Resort",
  industry: "Hospitality",
  offerings: ["Rooms"],
};
const section = {
  id: sectionId,
  kind: "hero",
  heading: "Example Resort",
  assetIds: [assetId],
};
const provenance = {
  id: assetId,
  origin: { kind: "client_supplied", reference: "Photo handoff" },
  rightsStatus: "unknown",
};
const inputAnalysis = {
  schemaVersion: 1,
  business,
  sections: [{ ...section, evidenceIds: [evidenceId] }],
  evidence: [
    {
      id: evidenceId,
      source: { kind: "manual", field: "Business brief" },
      excerpt: "Resort offers rooms",
    },
  ],
  unknowns: [
    { field: "serviceArea", reason: "Waiting for client confirmation" },
  ],
  identity: [{ summary: "Hospitality business", evidenceIds: [evidenceId] }],
  seo: [],
  usability: [],
  assets: [provenance],
};

const viewport = { columns: 1, gapRem: 1, navigation: "collapsed" };
const font = { family: "system-sans", weight: 400, sizeRem: 1 };
const specification = {
  schemaVersion: 1,
  artDirection: "Warm colors and photography",
  composition: { hero: "split", contentMaxWidthPx: 1200, sectionGapRem: 3 },
  typography: { heading: { ...font, weight: 700, sizeRem: 3 }, body: font },
  palette: {
    background: "#ffffff",
    surface: "#eeeeee",
    text: "#222222",
    accent: "#105040",
    onAccent: "#ffffff",
  },
  ornaments: ["divider"],
  sections: [{ sectionId, layout: "split" }],
  responsive: {
    mobile: viewport,
    tablet: viewport,
    desktop: { ...viewport, columns: 2, navigation: "expanded" },
  },
};
const concepts = [6, 7, 8].map((n) => ({
  id: uuid(n),
  projectId,
  analysisId,
  name: `Concept ${n}`,
  specification,
}));

const approvedContentId = uuid(9);
const digest = "a".repeat(64);
const authorizedAsset = {
  provenance: {
    ...provenance,
    rightsStatus: "permission_documented",
    rightsHolder: "Example Resort",
    license: "Preview permission",
  },
  storageKey: "projects/first/photo.webp",
  sha256: digest,
  mediaType: "image/webp",
  alt: "Exterior of the resort",
  permissionReference: "Approval record 1",
};
const renderInput = {
  projectId,
  conceptId: uuid(6),
  approvedContentId,
  specification,
  approvedContent: {
    schemaVersion: 1,
    business,
    sections: [section],
    assets: [authorizedAsset],
  },
};

describe("analysis, design, and preview contracts", () => {
  it("accepts a sourced analysis while retaining unknown asset rights", () => {
    expect(analysis.parse(inputAnalysis).assets[0].rightsStatus).toBe(
      "unknown",
    );
  });

  it("rejects dangling source and asset references", () => {
    expect(analysis.safeParse({ ...inputAnalysis, evidence: [] }).success).toBe(
      false,
    );
    expect(analysis.safeParse({ ...inputAnalysis, assets: [] }).success).toBe(
      false,
    );
  });

  it("validates design tokens, section ordering, and concept set boundaries", () => {
    expect(conceptSet.safeParse(concepts).success).toBe(true);
    expect(
      conceptSet.safeParse([concepts[0], concepts[0], concepts[1]]).success,
    ).toBe(false);
    expect(
      conceptSet.safeParse([
        concepts[0],
        concepts[1],
        { ...concepts[2], analysisId: uuid(99) },
      ]).success,
    ).toBe(false);
    expect(
      designSpecification.safeParse({
        ...specification,
        sections: [...specification.sections, ...specification.sections],
      }).success,
    ).toBe(false);
    expect(
      designSpecification.safeParse({
        ...specification,
        palette: { ...specification.palette, accent: "url(example)" },
      }).success,
    ).toBe(false);
  });

  it("requires approved sections and authorized storage-backed assets for rendering", () => {
    expect(previewRendererInput.safeParse(renderInput).success).toBe(true);
    const content = renderInput.approvedContent;
    for (const assets of [
      [],
      [{ ...authorizedAsset, provenance }],
      [{ ...authorizedAsset, storageKey: "projects/../photo.webp" }],
    ]) {
      expect(
        previewRendererInput.safeParse({
          ...renderInput,
          approvedContent: { ...content, assets },
        }).success,
      ).toBe(false);
    }
    expect(
      previewRendererInput.safeParse({
        ...renderInput,
        approvedContent: {
          ...content,
          sections: [{ ...section, id: uuid(99) }],
        },
      }).success,
    ).toBe(false);
  });

  it("validates each typed completion result and requires the render snapshot", () => {
    const conceptId = uuid(6);
    expect(
      jobPayload.safeParse({ kind: "render_preview", conceptId }).success,
    ).toBe(false);
    expect(
      jobPayload.safeParse({
        kind: "render_preview",
        conceptId,
        approvedContentId,
      }).success,
    ).toBe(true);
    for (const result of [
      { kind: "analyze", analysis: inputAnalysis },
      { kind: "generate_concepts", concepts },
      {
        kind: "render_preview",
        artifact: {
          conceptId,
          projectId,
          approvedContentId,
          artifactKey: "output/site",
          sha256: digest,
        },
      },
      {
        kind: "publish_preview",
        deployment: {
          deploymentId: "deployment-1",
          url: "https://example.com",
        },
      },
    ]) {
      expect(jobResult.safeParse(result).success).toBe(true);
    }
    expect(
      jobResult.safeParse({ kind: "analyze", deployment: {} }).success,
    ).toBe(false);
  });
});
