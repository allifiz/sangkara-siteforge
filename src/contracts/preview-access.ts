import { z } from "zod";
import { id, label } from "./primitives";

const timestamp = z.iso.datetime({ offset: true });
export const contentDigest = z.string().regex(/^[a-f0-9]{64}$/);
const revision = z.number().int().positive();
const reason = z.enum(["withdrawn", "rights_changed", "superseded"]);
const projectAsset = z.object({
  projectId: id,
  assetId: id,
  sha256: contentDigest,
  revision,
});

export const assetAuthorization = z.discriminatedUnion("state", [
  projectAsset.extend({
    state: z.literal("active"),
    allowedUses: z
      .array(z.enum(["preview-image", "preview-font"]))
      .min(1)
      .max(2),
    permissionReference: label,
    approvedBy: id,
    approvedAt: timestamp,
    expiresAt: timestamp.nullable(),
  }),
  projectAsset.extend({
    state: z.literal("revoked"),
    revokedAt: timestamp,
    revokedBy: id,
    reason,
  }),
]);

export const previewReleaseBinding = z.object({
  projectId: id,
  previewId: id,
  releaseId: id,
  releaseRevision: revision,
  approvedContentId: id,
  artifactSha256: contentDigest,
});

export const thumbnailDescriptor = z.strictObject({
  id,
  binding: previewReleaseBinding,
  sha256: contentDigest,
  mediaType: z.enum(["image/avif", "image/jpeg", "image/png", "image/webp"]),
  width: z.number().int().min(1).max(1600),
  height: z.number().int().min(1).max(1600),
  alt: label,
});

export const previewDeliveryRequest = z.discriminatedUnion("resource", [
  z.strictObject({ resource: z.literal("document"), previewId: id }),
  z.strictObject({
    resource: z.literal("thumbnail"),
    previewId: id,
    thumbnailId: id,
  }),
]);

/** Transient form body for the configured preview origin. Never put it in a URL. */
export const previewHandoff = z.strictObject({
  grant: z.string().regex(/^[A-Za-z0-9_-]{43,128}$/),
  expiresAt: timestamp,
});

export const previewRevocation = z.discriminatedUnion("target", [
  z.strictObject({
    target: z.literal("release"),
    projectId: id,
    releaseId: id,
    expectedRevision: revision,
    reason,
  }),
  z.strictObject({
    target: z.literal("asset"),
    projectId: id,
    assetId: id,
    expectedRevision: revision,
    reason,
  }),
]);

export type AssetAuthorization = z.infer<typeof assetAuthorization>;
export type PreviewReleaseBinding = z.infer<typeof previewReleaseBinding>;
export type ThumbnailDescriptor = z.infer<typeof thumbnailDescriptor>;
export type PreviewDeliveryRequest = z.infer<typeof previewDeliveryRequest>;
export type PreviewHandoff = z.infer<typeof previewHandoff>;
export type PreviewRevocation = z.infer<typeof previewRevocation>;

/** Internal metadata returned only after a fresh access and rights check. */
export type PreviewAccessDecision =
  | { allowed: false }
  | {
      allowed: true;
      binding: PreviewReleaseBinding;
      expiresAt: string;
      thumbnail?: ThumbnailDescriptor;
    };

export interface PreviewAccessPolicy {
  authorize(input: {
    verifiedUserId: string;
    projectId: string;
    request: PreviewDeliveryRequest;
  }): Promise<PreviewAccessDecision>;
}
