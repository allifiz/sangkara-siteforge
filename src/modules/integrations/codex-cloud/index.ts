import { randomUUID } from "node:crypto";
import type { CodexCloudProvider } from "../../../contracts/generation";
import { createCliCodexCloudProvider } from "./cli";
import { readCloudConfig } from "./config";
import { waitForEventWrite } from "./event-persistence";

export const mockCodexCloudProvider: CodexCloudProvider = {
  async launch({ appendEvent, signal }) {
    if (signal.aborted) return { kind: "not_started", reason: "aborted" };
    const threadId = randomUUID();
    try {
      await waitForEventWrite(
        appendEvent({ kind: "thread_observed", threadId }, signal),
        signal,
      );
      signal.throwIfAborted();
      await waitForEventWrite(
        appendEvent({ kind: "activity", stage: "turn_completed" }, signal),
        signal,
      );
    } catch {
      return {
        kind: "reconciliation_required",
        reason: signal.aborted ? "aborted" : "event_store_failed",
        threadId,
      };
    }
    return { kind: "reported_complete", threadId };
  },
};

/** Worker-only composition. The web application must never configure or import a live provider. */
export function createConfiguredCloudProvider(
  env: Record<string, string | undefined>,
): CodexCloudProvider | null {
  const selected = readCloudConfig(env);
  if (selected.mode === "off") return null;
  if (selected.mode === "mock") return mockCodexCloudProvider;
  return createCliCodexCloudProvider(selected.config);
}

export { createCliGenerationProviderFactory } from "./cli";
export { PostgresGenerationStore, enqueueGeneration } from "./store";
export { createGenerationWorker } from "./worker";
export { GitHubGenerationRepository } from "./repository";
