"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { Analysis } from "../../contracts/domain";

import type { ProjectWorkflow } from "../../contracts/api";

function initialCopy(
  analysis: Analysis,
  demoAsset?: ProjectWorkflow["demoAsset"],
) {
  return JSON.stringify(
    {
      schemaVersion: 1,
      business: analysis.business,
      sections: analysis.sections.map(({ id, kind, heading, body }) => ({
        id,
        kind,
        heading,
        body,
        assetIds: demoAsset && kind === "hero" ? [demoAsset.provenance.id] : [],
      })),
      assets: demoAsset ? [demoAsset] : [],
    },
    null,
    2,
  );
}

export function ProjectPipeline({ id }: { id: string }) {
  const root = "/api/v1";
  const workflow = `${root}/projects/${id}/workflow`;
  const portal = `${root}/portal/${id}`;
  const [data, setData] = useState<ProjectWorkflow>();
  const [copy, setCopy] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        const response = await fetch(workflow, { cache: "no-store" });
        if (response.ok && active) {
          const result = (await response.json()).data as ProjectWorkflow;
          if (!active) return;
          setData(result);
          if (result.analysis)
            setCopy(
              (current) =>
                current ||
                initialCopy(result.analysis!.result, result.demoAsset),
            );
        }
      } catch {
        // Keep the last successful state during transient polling failures.
      }
    }
    void refresh();
    const timer = setInterval(refresh, 1500);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [workflow]);

  async function act(
    path: string,
    key: string,
    body?: unknown,
    method = "POST",
  ) {
    setBusy(true);
    setStatus("");
    try {
      const response = await fetch(path, {
        method,
        headers: { "Content-Type": "application/json", "Idempotency-Key": key },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error?.message ?? "Request failed.");
      setStatus(
        response.status === 202
          ? "Job queued. Check progress below."
          : "Saved.",
      );
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Request failed.");
    } finally {
      setBusy(false);
    }
  }

  if (!data) return null;
  const snapshot = data.snapshots[0]?.id;

  return (
    <section className="sf-panel p-5 space-y-4">
      <h2>Preview workflow</h2>
      <div className="flex flex-wrap gap-3">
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
        <Link className="sf-button secondary" href={`/portal/${id}`}>
          Open review workspace
        </Link>
      </div>
      {data.analysis && (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            try {
              void act(`${portal}/approved-content`, crypto.randomUUID(), {
                content: JSON.parse(copy),
                permissionsVerified: true,
              });
            } catch {
              setStatus("Enter valid approved content JSON.");
            }
          }}
        >
          <label className="block" htmlFor="approved-copy">
            Approved business content and asset manifest
          </label>
          <textarea
            id="approved-copy"
            className="w-full rounded border p-2 font-mono text-sm"
            rows={8}
            value={copy}
            onChange={(event) => setCopy(event.target.value)}
          />
          <label className="block">
            <input type="checkbox" required /> I verified the content and
            permission for every listed asset.
          </label>
          <button className="sf-button" disabled={busy}>
            Approve content
          </button>
        </form>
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
                {preview && !preview.published && (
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
  );
}
