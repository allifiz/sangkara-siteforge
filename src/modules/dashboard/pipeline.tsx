"use client";
import Link from "next/link";
import { useCallback, useState } from "react";
import type { ProjectWorkflow } from "../../contracts/api";
import { AgentManager } from "./agent-manager";
import { ApprovalForm } from "./approval-form";
import { useSerialPoll } from "./poll";

export function ProjectPipeline({
  id,
  onEnqueued,
  demo,
}: {
  id: string;
  onEnqueued: () => void;
  demo: boolean;
}) {
  const root = "/api/v1";
  const workflow = `${root}/projects/${id}/workflow`;
  const portal = `${root}/portal/${id}`;
  const [data, setData] = useState<ProjectWorkflow>();
  const [loadError, setLoadError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const load = useCallback(
    async (signal: AbortSignal) => {
      try {
        const response = await fetch(workflow, { cache: "no-store", signal });
        if (!response.ok) {
          if (!signal.aborted && [401, 403, 404].includes(response.status)) {
            setData(undefined);
            setLoadError(true);
            return null;
          }
          throw new Error();
        }
        const result = (await response.json()).data as ProjectWorkflow;
        if (!signal.aborted) {
          setData(result);
          setLoadError(false);
        }
        return 2000;
      } catch {
        if (!signal.aborted) setLoadError(true);
        return 4000;
      }
    },
    [workflow],
  );
  const refresh = useSerialPoll(load);

  async function act(path: string, key: string, body?: unknown) {
    setBusy(true);
    setStatus("");
    try {
      const response = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": key },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error?.message ?? "Request failed.");
      if (response.status === 202) onEnqueued();
      refresh();
      setStatus(
        response.status === 202
          ? "Job queued. Check progress below."
          : "Saved.",
      );
      return true;
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Request failed.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (!data)
    return (
      <section className="sf-panel sf-pipeline">
        <h2>Preview workflow</h2>
        {loadError ? (
          <>
            <p role="alert">Couldn’t load the preview workflow.</p>
            <button className="sf-button secondary" onClick={refresh}>
              Retry workflow
            </button>
          </>
        ) : (
          <p role="status">Loading preview workflow…</p>
        )}
      </section>
    );
  const snapshot = data.snapshots[0]?.id;

  return (
    <>
      <section className="sf-panel sf-pipeline">
        <h2>Preview workflow</h2>
        <div className="sf-generation-actions">
          <button
            className="sf-button"
            disabled={busy}
            onClick={() =>
              void act(`${root}/analysis/${id}`, crypto.randomUUID())
            }
          >
            Analyze intake
          </button>
          {data.analysis && data.concepts.length === 0 && (
            <button
              className="sf-button"
              disabled={busy}
              onClick={() =>
                void act(
                  `${root}/design/${id}`,
                  `concepts-${data.analysis!.id}`,
                  { analysisId: data.analysis!.id },
                )
              }
            >
              Generate concepts
            </button>
          )}
          {demo && (
            <a className="sf-button secondary" href="#agent-manager">
              Agent Manager
            </a>
          )}
          <Link className="sf-button secondary" href={`/portal/${id}`}>
            Open review workspace
          </Link>
        </div>
        {loadError && (
          <p role="status">Workflow updates are temporarily unavailable.</p>
        )}
        {data.analysis && (
          <ApprovalForm
            key={data.analysis.id}
            analysis={data.analysis.result}
            asset={data.demoAsset}
            busy={busy}
            approve={(content) =>
              act(`${portal}/approved-content`, crypto.randomUUID(), {
                content,
                permissionsVerified: true,
              })
            }
          />
        )}
        {data.concepts.length > 0 && (
          <ul className="space-y-2">
            {data.concepts.map((concept) => {
              const preview = data.previews.find(
                (item) =>
                  item.conceptId === concept.id &&
                  item.approvedContentId === snapshot,
              );
              return (
                <li
                  className="flex flex-wrap items-center gap-3"
                  key={concept.id}
                >
                  <strong>{concept.name}</strong>
                  {snapshot && !preview && (
                    <button
                      disabled={busy}
                      className="sf-button secondary"
                      onClick={() =>
                        void act(workflow, `render-${concept.id}-${snapshot}`, {
                          conceptId: concept.id,
                          approvedContentId: snapshot,
                        })
                      }
                    >
                      Render preview
                    </button>
                  )}
                  {preview && !preview.published && demo && (
                    <button
                      disabled={busy}
                      className="sf-button secondary"
                      onClick={() =>
                        void act(
                          `${root}/publishing/${id}`,
                          `publish-${preview.id}`,
                          { previewId: preview.id },
                        )
                      }
                    >
                      Simulate publication
                    </button>
                  )}
                  {preview?.published && <span>Publication simulated</span>}
                </li>
              );
            })}
          </ul>
        )}
        {status && <p role="status">{status}</p>}
      </section>
      <AgentManager
        id={id}
        snapshots={data.snapshots}
        hasConcepts={data.concepts.length > 0}
      />
    </>
  );
}
