"use client";

import { useCallback, useRef, useState, type FormEvent } from "react";
import type { ProjectWorkflow } from "../../contracts/api";
import {
  generationLabels,
  type Activity,
  type AttemptView,
  type GenerationCommand,
  type GenerationView,
  type TaskView,
} from "./generation-model";
import { useSerialPoll } from "./poll";

const engines = {
  codex_cloud: {
    name: "Codex Cloud",
    description:
      "Advanced design and implementation with agent activity and verification.",
  },
  quick_generate: {
    name: "Quick Generate",
    description: "Fast concepts from the SiteForge template engine.",
  },
} satisfies Record<TaskView["provider"], { name: string; description: string }>;

const activityLabels: Record<Activity["stage"], string> = {
  turn_started: "Work started",
  working: "Developing concepts",
  file_change: "Files updated",
  command: "Verification command observed",
  turn_completed: "Agent work finished",
  turn_failed: "Agent work failed",
};

const activeStates = new Set<TaskView["state"]>([
  "queued",
  "running",
  "reconciling",
  "validating",
  "cancel_requested",
]);
const time = new Intl.DateTimeFormat("en-GB", {
  timeStyle: "medium",
  timeZone: "Asia/Jakarta",
});
const date = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Jakarta",
});

function duration(milliseconds: number) {
  const seconds = Math.floor(milliseconds / 1000);
  const minutes = Math.floor(seconds / 60);
  return minutes ? `${minutes}m ${seconds % 60}s` : `${seconds}s`;
}

function Attempt({
  attempt,
  provider,
}: {
  attempt: AttemptView;
  provider: TaskView["provider"];
}) {
  return (
    <li className="sf-attempt">
      <div className="sf-attempt-head">
        <h4>Attempt {attempt.number}</h4>
        <span className="sf-tag" data-state={attempt.state}>
          {generationLabels[attempt.state]}
        </span>
      </div>
      <dl className="sf-run-meta">
        <div>
          <dt>Attempt ID</dt>
          <dd>
            <code>{attempt.id}</code>
          </dd>
        </div>
        <div>
          <dt>Duration</dt>
          <dd>
            {attempt.durationMs === null
              ? "Pending"
              : duration(attempt.durationMs)}
          </dd>
        </div>
        {provider === "codex_cloud" && (
          <div>
            <dt>Agent session</dt>
            <dd>
              {attempt.sessionObserved ? "Observed" : "Awaiting observation"}
            </dd>
          </div>
        )}
      </dl>
      {attempt.verification ? (
        <div className="sf-verification">
          <h5>
            {attempt.verification.validation.policyVersion.startsWith("fixture")
              ? "Fixture verification"
              : "Sandbox verification"}
          </h5>
          <dl className="sf-run-meta">
            <div>
              <dt>Verified branch</dt>
              <dd>
                <code>{attempt.verification.source.name}</code>
              </dd>
            </div>
            <div>
              <dt>Verified commit</dt>
              <dd>
                <code>{attempt.verification.source.commit}</code>
              </dd>
            </div>
          </dl>
          <ul aria-label="Verification results">
            {(["security", "build", "responsive"] as const).map((check) => (
              <li key={check}>
                <span className="sf-check">{check}</span>
                <span
                  className="sf-tag"
                  data-state={
                    attempt.verification!.validation[check] === "passed"
                      ? "succeeded"
                      : "failed"
                  }
                >
                  {attempt.verification!.validation[check]}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="sf-muted">
          {attempt.state === "failed" || attempt.state === "canceled"
            ? "No verification results for this attempt."
            : "Source and verification results are pending evidence."}
        </p>
      )}
    </li>
  );
}

export function AgentManager({
  id,
  snapshots,
  hasConcepts,
}: {
  id: string;
  snapshots: ProjectWorkflow["snapshots"];
  hasConcepts: boolean;
}) {
  const url = `/api/v1/projects/${id}/generation`;
  const cursor = useRef(0);
  const [view, setView] = useState<GenerationView>();
  const [activity, setActivity] = useState<Activity[]>([]);
  const [connectionError, setConnectionError] = useState(false);
  const [selectedId, setSelectedId] = useState("");
  const [provider, setProvider] = useState<TaskView["provider"]>("codex_cloud");
  const [count, setCount] = useState(3);
  const [snapshotId, setSnapshotId] = useState("");
  const [parent, setParent] = useState<TaskView>();
  const [busy, setBusy] = useState(false);
  const mutating = useRef(false);
  const previous = useRef<{ fingerprint: string; key: string } | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(
    async (signal: AbortSignal) => {
      try {
        const after = cursor.current;
        const response = await fetch(`${url}?after=${after}`, {
          cache: "no-store",
          signal,
        });
        if ([401, 403, 404].includes(response.status)) {
          if (!signal.aborted) {
            cursor.current = 0;
            setView(undefined);
            setActivity([]);
            setConnectionError(true);
          }
          return null;
        }
        if (!response.ok) throw new Error();
        const { data } = (await response.json()) as { data: GenerationView };
        if (signal.aborted) return null;
        setView(data);
        setConnectionError(false);
        if (!data.enabled) return null;
        cursor.current = data.nextCursor;
        if (data.events.length || data.reset) {
          setActivity((current) => [
            ...(data.reset ? [] : current),
            ...data.events,
          ]);
        }
        if (data.hasMore) return 0;
        return data.tasks.some((item) => activeStates.has(item.state))
          ? 750
          : 5000;
      } catch {
        if (!signal.aborted) setConnectionError(true);
        return 4000;
      }
    },
    [url],
  );

  const refresh = useSerialPoll(load);

  async function send(command: GenerationCommand, message: string) {
    if (mutating.current) return;
    mutating.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    const fingerprint = JSON.stringify(command);
    const key =
      previous.current?.fingerprint === fingerprint
        ? previous.current.key
        : crypto.randomUUID();
    previous.current = { fingerprint, key };
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": key },
        body: fingerprint,
      });
      const body = await response.json();
      if (!response.ok)
        throw new Error(
          body.error?.message ?? "The request could not be accepted.",
        );
      previous.current = null;
      setSelectedId(body.data.id);
      setNotice(message);
      if (command.action === "start") setParent(undefined);
    } catch (cause) {
      setError(
        cause instanceof Error && cause.name === "Error"
          ? cause.message
          : "Could not confirm the request. Try again.",
      );
    } finally {
      mutating.current = false;
      setBusy(false);
      refresh();
    }
  }

  const snapshot =
    parent?.approvedContentId ??
    (snapshots.some((item) => item.id === snapshotId)
      ? snapshotId
      : snapshots[0]?.id);
  const enabled = view?.enabled;
  const durable = view?.enabled && view.durable;
  const liveSandbox = view?.enabled && view.liveSandbox;
  const tasks = view?.enabled ? view.tasks : [];
  const selected = tasks.find((task) => task.id === selectedId) ?? tasks[0];
  const hasActive = tasks.some((item) => activeStates.has(item.state));
  const selectedActivity = activity.filter(
    (item) => item.taskId === selected?.id,
  );

  function start(event: FormEvent) {
    event.preventDefault();
    if (!snapshot) return;
    void send(
      {
        action: "start",
        provider: durable ? "codex_cloud" : provider,
        conceptCount: durable ? 1 : count,
        approvedContentId: snapshot,
        parentTaskId: parent?.id,
      },
      "Generation request accepted.",
    );
  }

  return (
    <section
      className="sf-panel sf-manager"
      aria-labelledby="sf-manager-title"
      id="agent-manager"
    >
      <header className="sf-manager-header">
        <div>
          <h2 id="sf-manager-title">Agent Manager</h2>
          <p>Configure concept generation and follow each attempt.</p>
        </div>
        {enabled && (
          <span className="sf-tag">
            {liveSandbox ? "Live sandbox" : "Fixture workspace"}
          </span>
        )}
      </header>
      {connectionError && (
        <div className="sf-manager-connection">
          <p role="alert">
            Activity connection interrupted.{" "}
            {enabled
              ? "Showing the last received update."
              : "Generation activity is unavailable."}
          </p>
          <button
            type="button"
            className="sf-button secondary"
            onClick={refresh}
          >
            Reconnect
          </button>
        </div>
      )}
      {!view && !connectionError && (
        <p className="sf-muted" role="status">
          Loading generation activity…
        </p>
      )}
      {view && !enabled && (
        <p className="sf-muted">
          Advanced generation is unavailable in this workspace. Quick Generate
          is available in the preview workflow.
        </p>
      )}
      {enabled && (
        <>
          <p className="sf-muted">
            {liveSandbox
              ? "Runs use the configured private Codex Cloud sandbox."
              : "Runs, activity and verification results are simulated."}{" "}
            Publication is unavailable in Agent Manager.
          </p>
          <form className="sf-generation-form" onSubmit={start}>
            <fieldset className="sf-intake" disabled={busy}>
              <legend>Generation engine</legend>
              <div>
                {(["codex_cloud", "quick_generate"] as const)
                  .filter((engine) => !durable || engine === "codex_cloud")
                  .map((engine) => (
                    <label key={engine}>
                      <input
                        type="radio"
                        name="engine"
                        checked={
                          (durable ? "codex_cloud" : provider) === engine
                        }
                        onChange={() => setProvider(engine)}
                      />
                      <span>
                        <strong>{engines[engine].name}</strong>
                        <small>{engines[engine].description}</small>
                      </span>
                    </label>
                  ))}
              </div>
            </fieldset>
            <div className="sf-generation-options">
              <label>
                Website concepts
                <select
                  value={durable ? 1 : count}
                  disabled={durable}
                  onChange={(event) => setCount(Number(event.target.value))}
                >
                  {[1, 2, 3].map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Approved content snapshot
                <select
                  disabled={!!parent || !snapshots.length}
                  value={snapshot ?? ""}
                  onChange={(event) => setSnapshotId(event.target.value)}
                >
                  {!snapshots.length && (
                    <option value="">Approval required</option>
                  )}
                  {snapshots.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.id.slice(0, 8)} ·{" "}
                      {date.format(new Date(item.approvedAt))}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {parent && (
              <div className="sf-revision">
                <span>
                  Revision of <code>{parent.id}</code>
                </span>
                <button
                  className="sf-button secondary"
                  type="button"
                  onClick={() => setParent(undefined)}
                >
                  Clear revision
                </button>
              </div>
            )}
            <div className="sf-generation-actions">
              <button
                className="sf-button"
                disabled={
                  busy ||
                  !snapshot ||
                  hasActive ||
                  connectionError ||
                  (durable && !hasConcepts)
                }
              >
                {parent ? "Queue revision" : "Queue generation"}
              </button>
              {!snapshot && (
                <p className="sf-muted">
                  Approve project content in the preview workflow to start.
                </p>
              )}
              {durable && !hasConcepts && (
                <p className="sf-muted">
                  Generate project concepts before queueing Codex Cloud.
                </p>
              )}
              {snapshot && hasActive && (
                <p className="sf-muted">
                  Wait for the current request to finish.
                </p>
              )}
            </div>
          </form>
          <div className="sf-generation-status">
            <p className={notice ? undefined : "sf-sr"} role="status">
              {notice}
            </p>
            {error && (
              <p className="sf-notice sf-error" role="alert">
                {error}
              </p>
            )}
          </div>
          <div className="sf-generation-grid">
            <div className="sf-generation-history">
              <h3>Generation history</h3>
              {!tasks.length && (
                <p className="sf-muted">No generation requests yet.</p>
              )}
              <ul>
                {tasks.map((task) => (
                  <li key={task.id}>
                    <button
                      type="button"
                      aria-pressed={task.id === selected?.id}
                      onClick={() => setSelectedId(task.id)}
                    >
                      <strong>{engines[task.provider].name}</strong>
                      <span>
                        <time dateTime={task.createdAt}>
                          {date.format(new Date(task.createdAt))}
                        </time>{" "}
                        · {task.conceptCount}{" "}
                        {task.conceptCount === 1 ? "concept" : "concepts"}
                      </span>
                      <span className="sf-tag" data-state={task.state}>
                        {generationLabels[task.state]}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            {selected && (
              <div className="sf-generation-detail">
                <div className="sf-run-heading">
                  <div>
                    <h3>{engines[selected.provider].name}</h3>
                    <p className="sf-muted" role="status">
                      {generationLabels[selected.state]}
                    </p>
                  </div>
                  <div className="sf-run-actions">
                    {selected.canCancel && (
                      <button
                        className="sf-button secondary"
                        disabled={busy || connectionError}
                        onClick={() =>
                          void send(
                            { action: "cancel", taskId: selected.id },
                            "Cancellation request accepted. Check the attempt status for its outcome.",
                          )
                        }
                      >
                        Request cancellation
                      </button>
                    )}
                    {selected.canRetry && (
                      <button
                        className="sf-button secondary"
                        disabled={busy || hasActive || connectionError}
                        onClick={() =>
                          void send(
                            { action: "retry", taskId: selected.id },
                            "Retry queued.",
                          )
                        }
                      >
                        Retry generation
                      </button>
                    )}
                    {selected.state === "succeeded" && (
                      <button
                        className="sf-button secondary"
                        disabled={busy || hasActive || connectionError}
                        onClick={() => {
                          setParent(selected);
                          setProvider(selected.provider);
                          setCount(selected.conceptCount);
                          setNotice(
                            "Revision selected. Review the request settings above.",
                          );
                        }}
                      >
                        Start revision
                      </button>
                    )}
                  </div>
                </div>
                {selected.state === "cancel_requested" && (
                  <p className="sf-muted">
                    The request was recorded. The outcome has yet to be
                    confirmed.
                  </p>
                )}
                {selected.state === "reconciling" && (
                  <p className="sf-muted">
                    Checking attempt evidence before deciding the final result.
                  </p>
                )}
                {selected.parentTaskId && (
                  <p className="sf-muted">
                    Revision of{" "}
                    <button
                      type="button"
                      className="sf-text-button"
                      onClick={() => setSelectedId(selected.parentTaskId!)}
                    >
                      {selected.parentTaskId}
                    </button>
                  </p>
                )}
                <div className="sf-activity">
                  <h4 id="sf-agent-activity">Live agent activity</h4>
                  <div
                    key={selected.id}
                    role="log"
                    aria-labelledby="sf-agent-activity"
                    aria-relevant="additions"
                  >
                    {!selectedActivity.length && (
                      <p className="sf-muted">Waiting for activity.</p>
                    )}
                    <ol>
                      {selectedActivity.map((item) => (
                        <li key={item.cursor}>
                          <time dateTime={item.observedAt}>
                            {time.format(new Date(item.observedAt))}
                          </time>
                          <span>{activityLabels[item.stage]}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                </div>
                <ol className="sf-attempts" aria-label="Attempt history">
                  {selected.attempts.map((attempt) => (
                    <Attempt
                      key={attempt.id}
                      attempt={attempt}
                      provider={selected.provider}
                    />
                  ))}
                </ol>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
