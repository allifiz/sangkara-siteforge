import { z } from "zod";
import { id } from "./domain";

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
