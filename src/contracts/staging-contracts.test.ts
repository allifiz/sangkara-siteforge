import { expect, it } from "vitest";
import { designBriefV2 } from "./design-v2";
import {
  assetAuthorization,
  previewDeliveryRequest,
  previewRevocation,
  thumbnailDescriptor,
} from "./preview-access";

const id = (i: number) =>
  `550e8400-e29b-41d4-a716-${String(i).padStart(12, "0")}`;
const sha256 = "a".repeat(64);

it("binds thumbnail metadata to a release revision without exposing a delivery URL", () => {
  const thumbnail = {
    id: id(1),
    binding: {
      projectId: id(2),
      previewId: id(3),
      releaseId: id(4),
      releaseRevision: 1,
      approvedContentId: id(5),
      artifactSha256: sha256,
    },
    sha256,
    width: 640,
    height: 360,
    mediaType: "image/webp",
    alt: "Split layout with a forest landscape",
  };
  expect(thumbnailDescriptor.safeParse(thumbnail).success).toBe(true);
  expect(
    thumbnailDescriptor.safeParse({ ...thumbnail, mediaType: "image/svg+xml" })
      .success,
  ).toBe(false);
  expect(
    previewDeliveryRequest.safeParse({
      resource: "thumbnail",
      previewId: id(3),
    }).success,
  ).toBe(false);
  expect(
    previewDeliveryRequest.safeParse({
      resource: "thumbnail",
      previewId: id(3),
      thumbnailId: id(1),
      actor: id(6),
    }).success,
  ).toBe(false);
});

it("requires recorded permission for active assets and an expected revision for revocation", () => {
  const asset = {
    projectId: id(1),
    assetId: id(2),
    sha256,
    revision: 1,
    state: "active",
    allowedUses: ["preview-font"],
    approvedBy: id(3),
    approvedAt: "2026-12-08T00:00:00Z",
    expiresAt: null,
  };
  expect(assetAuthorization.safeParse(asset).success).toBe(false);
  expect(
    assetAuthorization.safeParse({
      ...asset,
      permissionReference: "Licensed font package",
    }).success,
  ).toBe(true);
  const request = {
    projectId: id(1),
    assetId: id(2),
    target: "asset",
    reason: "rights_changed",
  };
  expect(previewRevocation.safeParse(request).success).toBe(false);
  expect(
    previewRevocation.safeParse({ ...request, expectedRevision: 1 }).success,
  ).toBe(true);
});

it("validates V2 industry treatments and CTA references against rendered approved content", () => {
  const placement = { columns: 1, mediaSide: "after", align: "start" };
  const font = {
    face: { source: "system", family: "system-sans" },
    weight: 400,
    sizeRem: 1,
    lineHeight: 1.5,
  };
  const layout = {
    placement: { mobile: placement, tablet: placement, desktop: placement },
    surface: "background",
    imagery: [],
    ctas: [],
    ornaments: [],
  };
  const content = {
    schemaVersion: 2,
    industry: "hospitality",
    name: "Banyu",
    sections: [
      {
        id: id(1),
        kind: "rooms",
        heading: "Rooms",
        items: [{ title: "Suite", description: "Forest views" }],
      },
      {
        id: id(2),
        kind: "contact",
        heading: "Enquire",
        body: "Contact the studio.",
      },
    ],
    actions: [
      { id: id(3), kind: "contact", label: "Enquire", contactSectionId: id(2) },
    ],
  };
  const specification = {
    schemaVersion: 2,
    artDirection: "Quiet and spacious",
    maxWidthPx: 1200,
    palette: {
      background: "#ffffff",
      surface: "#eeeeee",
      text: "#222222",
      accent: "#104432",
      onAccent: "#ffffff",
    },
    typography: { heading: font, body: font },
    sections: [
      {
        ...layout,
        sectionId: id(1),
        component: "room-grid",
        ctas: [{ actionId: id(3), slot: "footer", emphasis: "primary" }],
      },
      { ...layout, sectionId: id(2), component: "contact" },
    ],
  };
  expect(designBriefV2.safeParse({ content, specification }).success).toBe(
    true,
  );
  expect(
    designBriefV2.safeParse({
      content,
      specification: {
        ...specification,
        sections: specification.sections.slice(0, 1),
      },
    }).success,
  ).toBe(false);
  expect(
    designBriefV2.safeParse({
      content,
      specification: {
        ...specification,
        sections: [
          { ...specification.sections[0], component: "menu-list" },
          specification.sections[1],
        ],
      },
    }).success,
  ).toBe(false);
});
