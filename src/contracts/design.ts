import { z } from "zod";
import { id, label, text } from "./primitives";

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const font = z.object({
  family: z.enum(["system-sans", "system-serif", "system-mono"]),
  weight: z.number().int().min(100).max(900).multipleOf(100),
  sizeRem: z.number().min(0.75).max(8),
});
const viewport = z.object({
  columns: z.number().int().min(1).max(4),
  gapRem: z.number().min(0).max(8),
  navigation: z.enum(["expanded", "collapsed"]),
});

export const designSpecification = z.object({
  schemaVersion: z.literal(1),
  artDirection: text,
  composition: z.object({
    hero: z.enum(["centered", "split", "full-bleed"]),
    contentMaxWidthPx: z.number().int().min(320).max(1920),
    sectionGapRem: z.number().min(0.5).max(12),
  }),
  typography: z.object({ heading: font, body: font }),
  palette: z.object({
    background: hexColor,
    surface: hexColor,
    text: hexColor,
    accent: hexColor,
    onAccent: hexColor,
  }),
  ornaments: z
    .array(z.enum(["divider", "rounded-corners", "border", "shadow"]))
    .max(4),
  sections: z
    .array(
      z.object({
        sectionId: id,
        layout: z.enum(["stack", "split", "grid"]),
      }),
    )
    .min(1)
    .max(30)
    .refine(
      (sections) =>
        new Set(sections.map(({ sectionId }) => sectionId)).size ===
        sections.length,
      "Section IDs must be unique",
    ),
  responsive: z.object({
    mobile: viewport,
    tablet: viewport,
    desktop: viewport,
  }),
});

export const concept = z.object({
  id,
  projectId: id,
  analysisId: id,
  name: label,
  specification: designSpecification,
});

export const conceptSet = z
  .tuple([concept, concept, concept])
  .superRefine((items, ctx) => {
    if (
      new Set(items.map((item) => item.id)).size !== 3 ||
      new Set(items.map((item) => item.projectId)).size !== 1 ||
      new Set(items.map((item) => item.analysisId)).size !== 1
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Expected three unique concepts for one project and analysis",
      });
    }
  });

export type Concept = z.infer<typeof concept>;
export type ConceptSet = z.infer<typeof conceptSet>;
