import { z } from "zod";
import { id, label, text, webUrl } from "./primitives";

export const business = z.object({
  name: label,
  industry: label.optional(),
  summary: text.optional(),
  serviceArea: label.optional(),
  offerings: z.array(label).max(30),
});

export const contentSection = z.object({
  id,
  kind: z.enum([
    "hero",
    "about",
    "offerings",
    "gallery",
    "faq",
    "contact",
    "custom",
  ]),
  heading: label,
  body: text.optional(),
  assetIds: z.array(id).max(12),
});

const evidence = z.object({
  id,
  source: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("website"), url: webUrl }),
    z.object({ kind: z.literal("manual"), field: label }),
  ]),
  excerpt: text,
});

const finding = z.object({
  summary: text,
  evidenceIds: z.array(id).min(1).max(20),
});

export const assetProvenance = z.object({
  id,
  origin: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("website"), url: webUrl }),
    z.object({ kind: z.literal("client_supplied"), reference: label }),
    z.object({ kind: z.literal("stock"), reference: label }),
    z.object({ kind: z.literal("studio"), reference: label }),
  ]),
  rightsHolder: label.optional(),
  license: label.optional(),
  rightsStatus: z.enum(["unknown", "restricted", "permission_documented"]),
});

export const analysis = z
  .object({
    schemaVersion: z.literal(1),
    business,
    sections: z
      .array(contentSection.extend({ evidenceIds: z.array(id).min(1).max(20) }))
      .max(30),
    evidence: z.array(evidence).max(100),
    unknowns: z.array(z.object({ field: label, reason: text })).max(30),
    identity: z.array(finding).max(30),
    seo: z.array(finding).max(30),
    usability: z.array(finding).max(30),
    assets: z.array(assetProvenance).max(60),
  })
  .superRefine((value, ctx) => {
    for (const key of ["sections", "evidence", "assets"] as const) {
      if (new Set(value[key].map(({ id }) => id)).size !== value[key].length) {
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: "IDs must be unique",
        });
      }
    }
    const evidenceIds = new Set(value.evidence.map(({ id }) => id));
    for (const key of ["sections", "identity", "seo", "usability"] as const) {
      value[key].forEach((item, index) => {
        if (item.evidenceIds.some((reference) => !evidenceIds.has(reference))) {
          ctx.addIssue({
            code: "custom",
            path: [key, index, "evidenceIds"],
            message: "Unknown evidence reference",
          });
        }
      });
    }
    const assetIds = new Set(value.assets.map(({ id }) => id));
    value.sections.forEach((section, index) => {
      if (section.assetIds.some((reference) => !assetIds.has(reference))) {
        ctx.addIssue({
          code: "custom",
          path: ["sections", index, "assetIds"],
          message: "Unknown asset reference",
        });
      }
    });
  });

export type Analysis = z.infer<typeof analysis>;
