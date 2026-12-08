import {
  branchForGeneration,
  generatedArtifact,
  storedGenerationEvent,
  type GenerationAttempt,
  type GenerationEvent,
  type GenerationTask,
} from "../../contracts/generation";
import type { z } from "zod";
import { DashboardError } from "./service";
import type {
  Activity,
  AttemptView,
  GenerationCommand,
  GenerationView,
  TaskView,
} from "./generation-model";

type StoredGenerationEvent = z.infer<typeof storedGenerationEvent>;
type State = GenerationTask["state"];
type Attempt = {
  record: GenerationAttempt;
  events: Array<StoredGenerationEvent & { cursor: number }>;
  cancelAt?: number;
  retryable: boolean;
};
type Entry = { task: GenerationTask; count: number; attempts: Attempt[] };
type Workspace = {
  entries: Map<string, Entry>;
  cursor: number;
  keys: Map<string, { fingerprint: string; id: string }>;
};

const limits = { history: 50, attempts: 3, events: 40, keys: 250 };
const repository = "siteforge/fixture";
const busy = (state: State) =>
  [
    "queued",
    "running",
    "reconciling",
    "validating",
    "cancel_requested",
  ].includes(state);
const cancellable = (state: State) => state === "queued" || state === "running";
const iso = (milliseconds: number) => new Date(milliseconds).toISOString();

export function createGenerationFixture(
  clock = Date.now,
  failFirstAttempt = false,
) {
  const projects = new Map<string, Workspace>();

  function tick(
    workspace: Workspace,
    entry: Entry,
    attempt: Attempt,
    now: number,
  ): AttemptView {
    const { record } = attempt;
    const started = Date.parse(record.createdAt);
    const elapsed = now - started;
    const cloud = entry.task.provider === "codex_cloud";
    const canceled =
      attempt.cancelAt !== undefined && attempt.cancelAt - started < 900;
    const cancelElapsed =
      attempt.cancelAt === undefined ? null : now - attempt.cancelAt;
    const validationAt =
      attempt.cancelAt === undefined
        ? 3900
        : Math.max(3900, attempt.cancelAt - started + 2600);
    const completedAt = validationAt + 1500;
    const willFail = attempt.retryable && attempt.cancelAt === undefined;
    const failureAt = 2000;
    const state = currentState();

    function currentState(): State {
      if (canceled) return "canceled";
      if (elapsed < 900) return "queued";
      if (willFail && elapsed >= failureAt) return "failed";
      if (elapsed >= completedAt) return "succeeded";
      if (elapsed >= validationAt) return "validating";
      if (cancelElapsed !== null)
        return cancelElapsed < 1400 ? "cancel_requested" : "reconciling";
      if (cloud && elapsed >= 2700) return "reconciling";
      return "running";
    }
    function emit(offset: number, event: GenerationEvent) {
      if (elapsed < offset || state === "canceled") return;
      const observedAt = iso(started + offset);
      if (attempt.events.some((existing) => existing.observedAt === observedAt))
        return;
      attempt.events.push({
        attemptId: record.id,
        sequence: attempt.events.length + 1,
        observedAt,
        event,
        cursor: ++workspace.cursor,
      });
    }
    if (
      cloud &&
      elapsed >= 900 &&
      state !== "canceled" &&
      !attempt.events.some((item) => item.event.kind === "thread_observed")
    ) {
      emit(900, { kind: "thread_observed", threadId: crypto.randomUUID() });
    }
    emit(901, { kind: "activity", stage: "turn_started" });
    emit(1450, { kind: "activity", stage: "working" });
    if (willFail) {
      emit(failureAt, { kind: "activity", stage: "turn_failed" });
    } else {
      emit(2100, { kind: "activity", stage: "file_change" });
      emit(validationAt, { kind: "activity", stage: "command" });
      emit(completedAt, { kind: "activity", stage: "turn_completed" });
    }
    const verified =
      state === "succeeded"
        ? generatedArtifact.parse({
            id: record.id,
            attemptId: record.id,
            projectId: entry.task.projectId,
            source: {
              repository,
              name: record.branch,
              baseCommit: record.baseCommit,
              commit: "b".repeat(40),
              verifiedAt: iso(started + validationAt),
            },
            sha256: "c".repeat(64),
            validation: {
              runId: record.id,
              policyVersion: "fixture-v1",
              checkedAt: iso(started + completedAt),
              security: "passed",
              build: "passed",
              responsive: "passed",
            },
          })
        : null;
    return {
      id: record.id,
      number: record.number,
      state,
      createdAt: record.createdAt,
      durationMs:
        state === "queued"
          ? null
          : state === "canceled"
            ? 0
            : Math.max(
                0,
                Math.min(
                  elapsed,
                  state === "failed" ? failureAt : completedAt,
                ) - 900,
              ),
      sessionObserved: attempt.events.some(
        (item) => item.event.kind === "thread_observed",
      ),
      verification: verified && {
        source: verified.source,
        validation: verified.validation,
      },
    };
  }

  function project(id: string) {
    let workspace = projects.get(id);
    if (!workspace) {
      workspace = { entries: new Map(), cursor: 0, keys: new Map() };
      projects.set(id, workspace);
    }
    return workspace;
  }

  function view(workspace: Workspace, entry: Entry, now: number): TaskView {
    const attempts = entry.attempts.map((attempt) =>
      tick(workspace, entry, attempt, now),
    );
    const latest = attempts[attempts.length - 1];
    const { id, approvedContentId, parentTaskId, provider, createdAt } =
      entry.task;
    return {
      id,
      approvedContentId,
      parentTaskId,
      provider,
      createdAt,
      attempts,
      conceptCount: entry.count,
      state: latest.state,
      canRetry:
        latest.state === "failed" &&
        entry.attempts.length < limits.attempts &&
        entry.attempts.at(-1)!.retryable,
      canCancel: cancellable(latest.state),
    };
  }

  return {
    read(projectId: string, after: number): GenerationView {
      const workspace = projects.get(projectId);
      if (!workspace)
        return {
          enabled: true,
          tasks: [],
          events: [],
          nextCursor: 0,
          hasMore: false,
          reset: after > 0,
        };
      const now = clock();
      const tasks = Array.from(workspace.entries.values(), (entry) =>
        view(workspace, entry, now),
      ).reverse();
      const reset = after > workspace.cursor;
      const activity: Activity[] = [];
      for (const entry of workspace.entries.values()) {
        for (const attempt of entry.attempts) {
          for (const item of attempt.events) {
            if (
              (reset || item.cursor > after) &&
              item.event.kind === "activity"
            ) {
              activity.push({
                cursor: item.cursor,
                attemptId: item.attemptId,
                taskId: entry.task.id,
                observedAt: item.observedAt,
                stage: item.event.stage,
              });
            }
          }
        }
      }
      const events = activity
        .sort((a, b) => a.cursor - b.cursor)
        .slice(0, limits.events);
      const hasMore = activity.length > events.length;
      return {
        enabled: true,
        tasks,
        events,
        hasMore,
        reset,
        nextCursor: hasMore
          ? events[events.length - 1].cursor
          : workspace.cursor,
      };
    },
    write(input: {
      projectId: string;
      actor: string;
      command: GenerationCommand;
      key: string;
      approvedContentIds: Set<string>;
    }) {
      const { projectId, actor, command, key, approvedContentIds } = input;
      const workspace = project(projectId);
      const fingerprint = JSON.stringify(command);
      const scopedKey = `${actor}:${command.action}:${key}`;
      const old = workspace.keys.get(scopedKey);
      if (old) {
        if (old.fingerprint !== fingerprint)
          throw new DashboardError("CONFLICT");
        return { id: old.id };
      }
      const now = clock();
      const active = Array.from(workspace.entries.values(), (entry) =>
        view(workspace, entry, now),
      ).some((task) => busy(task.state));
      if (workspace.keys.size >= limits.keys)
        throw new DashboardError("CONFLICT");
      let entry: Entry;
      if (command.action === "start") {
        if (!approvedContentIds.has(command.approvedContentId))
          throw new DashboardError("NOT_FOUND");
        if (command.parentTaskId) {
          const parent = workspace.entries.get(command.parentTaskId);
          if (
            !parent ||
            parent.task.approvedContentId !== command.approvedContentId
          )
            throw new DashboardError("NOT_FOUND");
          if (view(workspace, parent, now).state !== "succeeded")
            throw new DashboardError("CONFLICT");
        }
        if (active || workspace.entries.size >= limits.history)
          throw new DashboardError("CONFLICT");
        entry = {
          task: {
            id: crypto.randomUUID(),
            projectId,
            requestedBy: actor,
            provider: command.provider,
            state: "queued",
            parentTaskId: command.parentTaskId ?? null,
            approvedContentId: command.approvedContentId,
            createdAt: iso(now),
          },
          count: command.conceptCount,
          attempts: [],
        };
        workspace.entries.set(entry.task.id, entry);
      } else {
        const found = workspace.entries.get(command.taskId);
        if (!found || !approvedContentIds.has(found.task.approvedContentId))
          throw new DashboardError("NOT_FOUND");
        entry = found;
        const state = view(workspace, entry, now);
        if (command.action === "retry" && (!state.canRetry || active))
          throw new DashboardError("CONFLICT");
        if (command.action === "cancel") {
          if (!state.canCancel) throw new DashboardError("CONFLICT");
          entry.attempts.at(-1)!.cancelAt = now;
        }
      }
      if (command.action !== "cancel") {
        const attemptId = crypto.randomUUID();
        entry.attempts.push({
          record: {
            id: attemptId,
            taskId: entry.task.id,
            number: entry.attempts.length + 1,
            state: "queued",
            repository,
            baseCommit: "a".repeat(40),
            branch: branchForGeneration(entry.task.id, attemptId),
            createdAt: iso(now),
          },
          events: [],
          retryable: failFirstAttempt && entry.attempts.length === 0,
        });
      }
      workspace.keys.set(scopedKey, { fingerprint, id: entry.task.id });
      return { id: entry.task.id };
    },
  };
}
