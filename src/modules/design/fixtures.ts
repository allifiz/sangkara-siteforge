import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { Analysis, ProjectSummary } from "../../contracts/domain";
import type { PreviewRendererInput } from "../../contracts/preview";

export const samples = {
  hospitality: [
    "Teras Sore",
    "A quiet stay above the valley",
    "Rooms & amenities",
    ["Garden rooms", "Valley rooms", "Breakfast terrace"],
    "An illustration of arched windows above a terrace",
  ],
  catering: [
    "Meja Pala",
    "Gather around a generous table",
    "Menus for gatherings",
    ["Shared plates", "Buffet menus", "Packed meals"],
    "An illustration of two plates set side by side",
  ],
  wedding: [
    "Rangkai Hari",
    "Make the day feel like yours",
    "Planning services",
    ["Ceremony planning", "Vendor coordination", "On-the-day support"],
    "An illustration of two interlocking rings",
  ],
  travel: [
    "Lintas Rimba",
    "Follow the ridge at first light",
    "Ways to travel",
    ["Guided ridge walks", "Village stays", "Custom itineraries"],
    "An illustration of mountain ridges and a low sun",
  ],
  laundry: [
    "Bilas Pagi",
    "Fresh laundry, clearly sorted",
    "Laundry services",
    ["Wash and fold", "Bedding care", "Pressing"],
    "An illustration of a front-loading washer",
  ],
  education: [
    "Ruang Tumbuh",
    "Make time to learn by doing",
    "Learning programs",
    ["After-school studio", "Weekend workshops", "Small-group tutoring"],
    "An illustration of three stacked books",
  ],
} as const;

export type DemoIndustry = keyof typeof samples;
export const fixtureId = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export async function makeFixture(industry: DemoIndustry) {
  const [name, heading, services, offerings, alt] = samples[industry];
  const offset = Object.keys(samples).indexOf(industry) * 100;
  const localId = (n: number) => fixtureId(offset + n);
  const project: ProjectSummary = {
    id: localId(1),
    name,
    input: { kind: "manual", description: "Fictional demo brief" },
    createdAt: "2026-01-01T00:00:00.000Z",
    sourceVersion: 1,
  };
  const evidenceId = localId(4);
  const assetId = localId(10);
  const business = {
    name,
    industry,
    offerings: [...offerings],
    serviceArea: "Bandung, Indonesia",
  };
  type Content = PreviewRendererInput["approvedContent"];
  type Section = Content["sections"][number];
  const sections: Section[] = [
    {
      id: localId(5),
      kind: "hero",
      heading,
      body: `${name} in Bandung, Indonesia.`,
      assetIds: [assetId],
    },
    {
      id: localId(6),
      kind: "about",
      heading: "About us",
      body: `Our work centers on ${offerings.map((item) => item.toLowerCase()).join(", ")}.`,
      assetIds: [],
    },
    { id: localId(7), kind: "offerings", heading: services, assetIds: [] },
    {
      id: localId(8),
      kind: "gallery",
      heading: "Illustrated details",
      assetIds: [assetId],
    },
    {
      id: localId(9),
      kind: "contact",
      heading: "Plan your visit",
      body: "We’re based in Bandung, Indonesia.",
      assetIds: [],
    },
  ];
  if (industry === "laundry") sections[4].heading = "Service area";
  if (industry === "wedding" || industry === "catering")
    sections[4].heading = "Planning your event";
  const provenance: Content["assets"][number]["provenance"] = {
    id: assetId,
    origin: {
      kind: "studio",
      reference: `Original SiteForge demo illustration for ${industry}`,
    },
    rightsHolder: "Sangkara SiteForge contributors",
    rightsStatus: "permission_documented",
    license: "CC0-1.0",
  };
  const image = await readFile(
    new URL(`./fixtures/${industry}.png`, import.meta.url),
  );
  const approvedContent: Content = {
    schemaVersion: 1,
    business,
    sections,
    assets: [
      {
        provenance,
        storageKey: `fixtures/${industry}.png`,
        mediaType: "image/png",
        alt,
        permissionReference:
          "Agent 04 fixture README, approved for demo preview use",
        sha256: createHash("sha256").update(image).digest("hex"),
      },
    ],
  };
  const result: Analysis = {
    schemaVersion: 1,
    business,
    sections: sections.map((section) => ({
      ...section,
      evidenceIds: [evidenceId],
    })),
    evidence: [
      {
        id: evidenceId,
        source: { kind: "manual", field: "Demo brief" },
        excerpt: "Fictional approved content for SiteForge previews.",
      },
    ],
    unknowns: [],
    identity: [],
    seo: [],
    usability: [],
    assets: [provenance],
  };
  return {
    project,
    analysis: { id: localId(2), result },
    approvedContent,
    approvedContentId: localId(3),
    image,
  };
}
