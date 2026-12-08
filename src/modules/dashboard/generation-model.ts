import { z } from "zod";
import {
  generationTask,
  type GeneratedArtifact,
  type GenerationAttempt,
  type GenerationEvent,
  type GenerationTask,
} from "../../contracts/generation";
import { id } from "../../contracts/primitives";

export const generationCommand = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("start"),
    provider: generationTask.shape.provider,
    approvedContentId: id,
    conceptCount: z.number().int().min(1).max(3),
    parentTaskId: id.optional(),
  }),
  z.strictObject({ action: z.literal("retry"), taskId: id }),
  z.strictObject({ action: z.literal("cancel"), taskId: id }),
]);
export type GenerationCommand = z.infer<typeof generationCommand>;
export const eventCursor = z
  .string()
  .regex(/^\d{1,10}$/)
  .transform(Number);

export interface Activity {
  cursor: number;
  taskId: string;
  attemptId: string;
  stage: Extract<GenerationEvent, { kind: "activity" }>["stage"];
  observedAt: string;
}

export interface AttemptView extends Pick<
  GenerationAttempt,
  "id" | "number" | "state" | "createdAt"
> {
  durationMs: number | null;
  sessionObserved: boolean;
  verification: Pick<GeneratedArtifact, "source" | "validation"> | null;
}

export interface TaskView extends Pick<
  GenerationTask,
  | "id"
  | "approvedContentId"
  | "parentTaskId"
  | "provider"
  | "state"
  | "createdAt"
> {
  conceptCount: number;
  attempts: AttemptView[];
  canRetry: boolean;
  canCancel: boolean;
}

export type GenerationView =
  | { enabled: false }
  | {
      enabled: true;
      durable?: boolean;
      liveSandbox?: boolean;
      tasks: TaskView[];
      events: Activity[];
      nextCursor: number;
      hasMore: boolean;
      reset: boolean;
    };

export const generationLabels = {
  queued: "Queued",
  running: "Running",
  reconciling: "Reconciling",
  validating: "Validating",
  succeeded: "Completed",
  failed: "Failed",
  cancel_requested: "Cancellation requested",
  canceled: "Canceled before start",
} satisfies Record<GenerationTask["state"], string>;
