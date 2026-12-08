import { z } from "zod";
import { designSpecification } from "./design";
import { contentDigest } from "./preview-access";
import { id, label, text } from "./primitives";

export const industry = z.enum([
  "hospitality",
  "catering",
  "education",
  "laundry",
  "travel",
  "wedding",
  "general",
]);

const fontFace = z.discriminatedUnion("source", [
  z.strictObject({
    source: z.literal("system"),
    family: z.enum(["system-sans", "system-serif", "system-mono"]),
  }),
  z.strictObject({
    source: z.literal("licensed"),
    assetId: id,
    sha256: contentDigest,
    fallback: z.enum(["system-sans", "system-serif", "system-mono"]),
  }),
]);
const fontRole = z.strictObject({
  face: fontFace,
  weight: z.number().int().min(100).max(900).multipleOf(100),
  sizeRem: z.number().min(0.75).max(8),
  lineHeight: z.number().min(1).max(2),
});
const media = z.strictObject({
  assetId: id,
  purpose: z.enum(["cover", "context", "detail", "gallery"]),
  fit: z.enum(["cover", "contain"]),
  focalPoint: z.object({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
  }),
});
const action = z.discriminatedUnion("kind", [
  z.strictObject({ id, kind: z.literal("section"), label, sectionId: id }),
  z.strictObject({
    id,
    kind: z.literal("contact"),
    label,
    contactSectionId: id,
  }),
]);

const card = z.strictObject({
  title: label,
  description: text,
  detail: label.optional(),
  assetId: id.optional(),
});
const baseSection = { id, heading: label };
export const businessSectionV2 = z.discriminatedUnion("kind", [
  z.strictObject({ ...baseSection, kind: z.literal("story"), body: text }),
  z.strictObject({ ...baseSection, kind: z.literal("contact"), body: text }),
  z.strictObject({
    ...baseSection,
    kind: z.literal("gallery"),
    assetIds: z.array(id).min(1).max(12),
  }),
  z.strictObject({
    ...baseSection,
    kind: z.enum([
      "rooms",
      "menu",
      "programs",
      "services",
      "itinerary",
      "packages",
    ]),
    items: z.array(card).min(1).max(20),
  }),
  z.strictObject({
    ...baseSection,
    kind: z.literal("faq"),
    items: z
      .array(z.strictObject({ question: label, answer: text }))
      .min(1)
      .max(20),
  }),
]);
export const businessContentV2 = z
  .strictObject({
    schemaVersion: z.literal(2),
    industry,
    name: label,
    summary: text.optional(),
    sections: z.array(businessSectionV2).min(1).max(30),
    actions: z.array(action).max(12),
  })
  .superRefine((content, ctx) => {
    const sections = new Map(
      content.sections.map((section) => [section.id, section.kind]),
    );
    if (
      sections.size !== content.sections.length ||
      new Set(content.actions.map(({ id }) => id)).size !==
        content.actions.length
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Content section and action IDs must be unique",
      });
    }
    for (const item of content.actions) {
      const valid =
        item.kind === "section"
          ? sections.has(item.sectionId)
          : sections.get(item.contactSectionId) === "contact";
      if (!valid)
        ctx.addIssue({
          code: "custom",
          path: ["actions"],
          message: "Action target is missing or incompatible",
        });
    }
  });

const placement = z.strictObject({
  columns: z.number().int().min(1).max(4),
  mediaSide: z.enum(["before", "after", "background"]),
  align: z.enum(["start", "center", "end"]),
});
const component = z.enum([
  "editorial",
  "contact",
  "gallery",
  "room-grid",
  "menu-list",
  "program-cards",
  "service-grid",
  "itinerary-timeline",
  "package-cards",
  "faq",
]);
const sectionLayout = z.strictObject({
  sectionId: id,
  component,
  placement: z.strictObject({
    mobile: placement,
    tablet: placement,
    desktop: placement,
  }),
  surface: z.enum(["background", "surface", "accent"]),
  imagery: z.array(media).max(4),
  ctas: z
    .array(
      z.strictObject({
        actionId: id,
        slot: z.enum(["intro", "inline", "footer"]),
        emphasis: z.enum(["primary", "secondary"]),
      }),
    )
    .max(3),
  ornaments: z
    .array(
      z.strictObject({
        kind: z.enum(["rule", "frame", "inset", "pattern"]),
        slot: z.enum(["edge", "background", "between"]),
      }),
    )
    .max(3),
});

export const designSpecificationV2 = z.strictObject({
  schemaVersion: z.literal(2),
  artDirection: text,
  palette: designSpecification.shape.palette,
  maxWidthPx: z.number().int().min(320).max(1920),
  typography: z.strictObject({
    heading: fontRole,
    body: fontRole,
    accent: fontRole.optional(),
  }),
  sections: z
    .array(sectionLayout)
    .min(1)
    .max(30)
    .refine(
      (sections) =>
        new Set(sections.map(({ sectionId }) => sectionId)).size ===
        sections.length,
      "Section placement IDs must be unique",
    ),
});

const componentSection = {
  editorial: "story",
  contact: "contact",
  gallery: "gallery",
  "room-grid": "rooms",
  "menu-list": "menu",
  "program-cards": "programs",
  "service-grid": "services",
  "itinerary-timeline": "itinerary",
  "package-cards": "packages",
  faq: "faq",
} as const;

export const designBriefV2 = z
  .strictObject({
    content: businessContentV2,
    specification: designSpecificationV2,
  })
  .superRefine(({ content, specification }, ctx) => {
    const sections = new Map(
      content.sections.map((section) => [section.id, section.kind]),
    );
    const placements = new Set(
      specification.sections.map(({ sectionId }) => sectionId),
    );
    const actions = new Map(
      content.actions.map((action) => [action.id, action]),
    );
    for (const [index, section] of specification.sections.entries()) {
      if (
        sections.get(section.sectionId) !== componentSection[section.component]
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["specification", "sections", index, "component"],
          message: "Component does not match approved content",
        });
      }
      for (const { actionId } of section.ctas) {
        const action = actions.get(actionId);
        if (
          !action ||
          !placements.has(
            action.kind === "section"
              ? action.sectionId
              : action.contactSectionId,
          )
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["specification", "sections", index, "ctas"],
            message: "CTA target must be rendered",
          });
        }
      }
    }
  });

export type BusinessContentV2 = z.infer<typeof businessContentV2>;
export type DesignSpecificationV2 = z.infer<typeof designSpecificationV2>;
export type DesignBriefV2 = z.infer<typeof designBriefV2>;
