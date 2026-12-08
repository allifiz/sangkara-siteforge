import { z } from "zod";
import { analysis, id } from "./domain";
import { authorizedAsset } from "./preview";

export const apiErrorCode = z.enum([
  "INVALID_INPUT",
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "NOT_FOUND",
  "CONFLICT",
  "INTERNAL",
]);

export type ApiResult<T> =
  | { data: T }
  | {
      error: {
        code: z.infer<typeof apiErrorCode>;
        message: string;
        requestId: string;
      };
    };

export const feedback = z.object({
  conceptId: id,
  message: z.string().trim().min(1).max(4000),
});
export const proposalDecision = z.object({
  decision: z.enum(["approved", "declined"]),
  expectedVersion: z.number().int().positive(),
});

export const renderPreviewRequest = z.strictObject({
  conceptId: id,
  approvedContentId: id,
});

export const projectWorkflow = z.object({
  analysis: z.object({ id, result: analysis }).nullable(),
  concepts: z.array(z.object({ id, name: z.string() })),
  snapshots: z.array(
    z.object({ id, approvedAt: z.iso.datetime({ offset: true }) }),
  ),
  previews: z.array(
    renderPreviewRequest.extend({ id, published: z.boolean() }),
  ),
  demoAsset: authorizedAsset.optional(),
});

export type ProjectWorkflow = z.infer<typeof projectWorkflow>;
