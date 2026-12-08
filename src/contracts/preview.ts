import { z } from "zod";
import { assetProvenance, business, contentSection } from "./analysis";
import { designSpecification } from "./design";
import { id, label } from "./primitives";

const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
const storageKey = z
  .string()
  .min(1)
  .max(512)
  .regex(/^[a-zA-Z0-9_-][a-zA-Z0-9_./-]*$/)
  .refine(
    (key) =>
      key.split("/").every((part) => part && part !== "." && part !== ".."),
    "Expected a storage key",
  );

export const authorizedAsset = z.object({
  provenance: assetProvenance.extend({
    rightsStatus: z.literal("permission_documented"),
    rightsHolder: label,
    license: label,
  }),
  storageKey,
  sha256,
  mediaType: z.enum(["image/avif", "image/jpeg", "image/png", "image/webp"]),
  alt: z.string().trim().max(200),
  permissionReference: label,
});

export const approvedPreviewContent = z
  .object({
    schemaVersion: z.literal(1),
    business,
    sections: z.array(contentSection).min(1).max(30),
    assets: z.array(authorizedAsset).max(60),
  })
  .superRefine((value, ctx) => {
    const assetIds = new Set(
      value.assets.map(({ provenance }) => provenance.id),
    );
    if (assetIds.size !== value.assets.length) {
      ctx.addIssue({
        code: "custom",
        path: ["assets"],
        message: "Authorized asset IDs must be unique",
      });
    }
    if (
      new Set(value.sections.map(({ id }) => id)).size !== value.sections.length
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["sections"],
        message: "Approved section IDs must be unique",
      });
    }
    value.sections.forEach((section, index) => {
      if (section.assetIds.some((reference) => !assetIds.has(reference))) {
        ctx.addIssue({
          code: "custom",
          path: ["sections", index, "assetIds"],
          message: "Asset is missing from the authorized manifest",
        });
      }
    });
  });

export const previewRendererInput = z
  .object({
    projectId: id,
    conceptId: id,
    approvedContentId: id,
    specification: designSpecification,
    approvedContent: approvedPreviewContent,
  })
  .superRefine((value, ctx) => {
    const sectionIds = new Set(
      value.approvedContent.sections.map(({ id }) => id),
    );
    if (
      value.specification.sections.some(
        ({ sectionId }) => !sectionIds.has(sectionId),
      )
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["specification", "sections"],
        message: "Design references a section outside the approved content",
      });
    }
  });

export const previewArtifact = z.object({
  projectId: id,
  conceptId: id,
  approvedContentId: id,
  artifactKey: storageKey,
  sha256,
});

export const publishedPreview = z.object({
  deploymentId: label,
  url: z.url({ protocol: /^https$/ }).max(2048),
});

export type PreviewRendererInput = z.infer<typeof previewRendererInput>;
export type PreviewArtifact = z.infer<typeof previewArtifact>;
export type PublishedPreview = z.infer<typeof publishedPreview>;
