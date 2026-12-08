"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { PortalProject, Proposal, ProposalBody } from "./contracts";
import { ConceptArt } from "./visuals";

type Tab = "concepts" | "revisions" | "proposal";
type Run = (
  path: string,
  method: "POST" | "PUT",
  body: Record<string, unknown>,
  message: string,
) => Promise<boolean>;
const tabs: { id: Tab; name: string; icon: string }[] = [
  { id: "concepts", name: "Concepts", icon: "◫" },
  { id: "revisions", name: "Revisions", icon: "≡" },
  { id: "proposal", name: "Proposal", icon: "◇" },
];

export function PortalWorkspace({
  projectId,
  fixture,
}: {
  projectId: string;
  fixture?: PortalProject;
}) {
  const [project, setProject] = useState(fixture);
  const [tab, setTab] = useState<Tab>("concepts");
  const [notice, setNotice] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const retry = useRef<{ signature: string; key: string } | null>(null);
  const api = `/api/v1/portal/${projectId}`;

  useEffect(() => {
    if (fixture) return;
    const abort = new AbortController();
    controller.current = abort;
    fetch(api, { signal: abort.signal })
      .then(async (response) => {
        const result = await response.json();
        if (response.ok) setProject(result.data);
        else setProblem(result.error.message);
      })
      .catch(() => {
        if (!abort.signal.aborted)
          setProblem(
            "The project could not be loaded. Try refreshing the page.",
          );
      });
    return () => abort.abort();
  }, [api, fixture]);

  const run: Run = async (path, method, body, message) => {
    if (!project || pending.current) return false;
    pending.current = true;
    setBusy(true);
    setProblem("");
    setNotice("");
    const signature = JSON.stringify([path, method, body]);
    const key =
      retry.current?.signature === signature
        ? retry.current.key
        : crypto.randomUUID();
    retry.current = { signature, key };

    try {
      if (fixture) {
        if (path === "/selection")
          setProject({ ...project, selection: String(body.conceptId) });
        if (path === "/revisions")
          setProject({
            ...project,
            revisions: [
              {
                id: key,
                conceptId: String(body.conceptId),
                message: String(body.message),
                state: "open",
                createdAt: new Date().toISOString(),
              },
              ...project.revisions,
            ],
          });
        if (path.endsWith("/decision") && project.proposal) {
          setProject({
            ...project,
            proposal: {
              ...project.proposal,
              state: body.decision === "approved" ? "approved" : "declined",
              decidedAt: new Date().toISOString(),
            },
          });
        }
      } else {
        const signal = controller.current?.signal;
        const response = await fetch(api + path, {
          method,
          signal,
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": key,
          },
          body: JSON.stringify(body),
        });
        const result = await response.json();
        if (!response.ok && response.status >= 500) throw new Error();
        if (response.ok || response.status === 409) {
          const refreshed = await fetch(api, { signal });
          if (!refreshed.ok) throw new Error();
          setProject((await refreshed.json()).data);
        }
        if (!response.ok) {
          retry.current = null;
          setProblem(result.error.message);
          return false;
        }
        if (path === "/approved-content")
          message += ` Snapshot ID: ${result.data.approvedContentId}`;
      }
      retry.current = null;
      setNotice(message);
      return true;
    } catch {
      setProblem("The request could not be confirmed. Retry the same action.");
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };

  if (!project)
    return (
      <main className="portal-entry">
        <p className="portal-kicker">Sangkara Karya</p>
        <h1>Client portal</h1>
        {problem ? (
          <>
            <p role="alert">{problem}</p>
            <Link href="/portal">Portal home</Link>
          </>
        ) : (
          <p role="status">Loading your project…</p>
        )}
      </main>
    );

  const selected = project.concepts.find(
    (concept) => concept.id === project.selection,
  );
  return (
    <div className="portal-frame">
      <aside className="portal-sidebar">
        <Link className="portal-brand" href="/portal">
          <span className="portal-brand-mark" aria-hidden="true">
            ✳
          </span>
          <span>
            Sangkara Karya<small>Client Studio</small>
          </span>
        </Link>
        <div className="portal-side-project">
          <span className="portal-kicker">Project</span>
          <strong>{project.name}</strong>
        </div>
        <nav aria-label="Project sections">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-current={item.id === tab ? "page" : undefined}
              onClick={() => {
                setTab(item.id);
                setProblem("");
                setNotice("");
              }}
            >
              <span aria-hidden="true">{item.icon}</span>
              {item.name}
            </button>
          ))}
        </nav>
        <div className="portal-side-footer">
          {fixture
            ? "Sample project"
            : project.role === "staff"
              ? "Studio access"
              : "Private project"}
        </div>
      </aside>
      <main className="portal-main">
        <header className="portal-top">
          <span>
            Client portal <span aria-hidden="true">/</span>{" "}
            <b>{project.name}</b>
          </span>
          <span className="portal-monogram" aria-hidden="true">
            {project.name.slice(0, 1)}
          </span>
        </header>
        <div className="portal-content" aria-busy={busy}>
          <header className="portal-intro">
            <p className="portal-kicker">{project.name} · Website project</p>
            <h1>
              {tab === "concepts"
                ? "Design concepts"
                : tab === "revisions"
                  ? "Revision requests"
                  : "Project proposal"}
            </h1>
            <p>
              {tab === "concepts"
                ? "Explore each direction and choose the one you’d like the studio to develop."
                : tab === "revisions"
                  ? "Share specific changes with the studio and follow their progress."
                  : "Review the scope, investment, and timeline for your project."}
            </p>
          </header>
          {notice && (
            <p className="portal-message" role="status">
              {notice}
            </p>
          )}
          {problem && (
            <p className="portal-message error" role="alert">
              {problem}
            </p>
          )}
          {tab === "concepts" && (
            <>
              {selected && (
                <p className="portal-message">
                  Selected direction <strong>{selected.name}</strong>
                </p>
              )}
              {project.concepts.length === 0 && (
                <p className="portal-panel">
                  The studio hasn’t released any concepts for review yet.
                </p>
              )}
              <div className="portal-grid">
                {project.concepts.map((concept, index) => (
                  <article
                    key={concept.id}
                    className={`portal-card ${concept.id === project.selection ? "selected" : ""}`}
                  >
                    {fixture ? (
                      <ConceptArt index={index} />
                    ) : (
                      <div className="portal-concept-cover" aria-hidden="true">
                        ◫
                      </div>
                    )}
                    <div className="portal-card-content">
                      <h2>{concept.name}</h2>
                      <p>{concept.direction}</p>
                      <div className="portal-card-actions">
                        <a
                          className="portal-button secondary"
                          href={concept.previewUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          View preview <span aria-hidden="true">↗</span>
                          <span className="portal-sr-only">
                            {" "}
                            (opens in a new tab)
                          </span>
                        </a>
                        {project.role === "client" && (
                          <button
                            className="portal-button primary"
                            disabled={busy || concept.id === project.selection}
                            onClick={() =>
                              void run(
                                "/selection",
                                "PUT",
                                { conceptId: concept.id },
                                `${concept.name} selected.`,
                              )
                            }
                          >
                            {concept.id === project.selection
                              ? "Selected"
                              : "Choose concept"}
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
              {project.staff && (
                <StaffPreviews
                  project={project}
                  run={run}
                  busy={busy}
                  report={setProblem}
                />
              )}
            </>
          )}
          {tab === "revisions" && (
            <Revisions project={project} run={run} busy={busy} />
          )}
          {tab === "proposal" && (
            <Proposals project={project} run={run} busy={busy} />
          )}
        </div>
      </main>
    </div>
  );
}

function Revisions({
  project,
  run,
  busy,
}: {
  project: PortalProject;
  run: Run;
  busy: boolean;
}) {
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    if (
      await run(
        "/revisions",
        "POST",
        { conceptId: values.get("concept"), message: values.get("message") },
        "Revision request sent.",
      )
    )
      form.reset();
  }
  return (
    <div className="portal-stack">
      {project.role === "client" && project.concepts.length > 0 && (
        <form className="portal-panel portal-form" onSubmit={submit}>
          <h2>Request a revision</h2>
          <label>
            Concept
            <select
              name="concept"
              defaultValue={project.selection ?? project.concepts[0].id}
            >
              {project.concepts.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            What would you like to change?
            <textarea name="message" rows={5} required maxLength={4000} />
          </label>
          <button className="portal-button primary" disabled={busy}>
            Send request
          </button>
        </form>
      )}
      <section className="portal-panel portal-stack">
        <h2>Request history</h2>
        {project.revisions.length === 0 && (
          <p>No revisions have been requested.</p>
        )}
        {project.revisions.map((item) => (
          <article className="portal-list-item" key={item.id}>
            <strong>
              {project.concepts.find(({ id }) => id === item.conceptId)?.name ??
                "Earlier concept"}
            </strong>
            <p className="portal-preserve">{item.message}</p>
            <small>
              {item.state === "open" ? "Open" : "Resolved"} ·{" "}
              {new Intl.DateTimeFormat("en", {
                dateStyle: "medium",
                timeZone: "UTC",
              }).format(new Date(item.createdAt))}
            </small>
            {project.role === "staff" && item.state === "open" && (
              <button
                className="portal-button secondary"
                disabled={busy}
                onClick={() =>
                  void run(
                    "/revisions/resolve",
                    "PUT",
                    { revisionId: item.id },
                    "Revision resolved.",
                  )
                }
              >
                Mark resolved
              </button>
            )}
          </article>
        ))}
      </section>
    </div>
  );
}

function Proposals({
  project,
  run,
  busy,
}: {
  project: PortalProject;
  run: Run;
  busy: boolean;
}) {
  const [confirm, setConfirm] = useState<"approved" | "declined" | null>(null);
  const proposal = project.proposal;
  return (
    <div className="portal-stack">
      {proposal ? (
        <section className="portal-panel portal-stack">
          <p className="portal-kicker">
            Version {proposal.version} · {proposal.state}
          </p>
          <h2>{proposal.body.title}</h2>
          <p className="portal-preserve">{proposal.body.scope}</p>
          <dl className="portal-facts">
            <div>
              <dt>Investment</dt>
              <dd>{proposal.body.investment}</dd>
            </div>
            <div>
              <dt>Timeline</dt>
              <dd>{proposal.body.timeline}</dd>
            </div>
          </dl>
          {project.role === "client" &&
            proposal.state === "sent" &&
            (project.decisionsEnabled ? (
              confirm ? (
                <div className="portal-stack">
                  <p>
                    Confirm that you want to{" "}
                    {confirm === "approved" ? "approve" : "decline"} version{" "}
                    {proposal.version}.
                  </p>
                  <div className="portal-card-actions">
                    <button
                      className="portal-button primary"
                      disabled={busy}
                      onClick={async () => {
                        await run(
                          `/proposals/${proposal.id}/decision`,
                          "PUT",
                          {
                            expectedVersion: proposal.version,
                            decision: confirm,
                          },
                          `Proposal ${confirm}.`,
                        );
                        setConfirm(null);
                      }}
                    >
                      Confirm {confirm === "approved" ? "approval" : "decline"}
                    </button>
                    <button
                      className="portal-button secondary"
                      disabled={busy}
                      onClick={() => setConfirm(null)}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="portal-card-actions">
                  <button
                    className="portal-button primary"
                    disabled={busy}
                    onClick={() => setConfirm("approved")}
                  >
                    Approve proposal
                  </button>
                  <button
                    className="portal-button secondary"
                    disabled={busy}
                    onClick={() => setConfirm("declined")}
                  >
                    Decline
                  </button>
                </div>
              )
            ) : (
              <p>
                The studio will confirm who can record a decision for this
                project.
              </p>
            ))}
        </section>
      ) : (
        <p className="portal-panel">
          A proposal will appear here once the studio sends it.
        </p>
      )}
      {project.staff && (
        <>
          <ProposalForm run={run} busy={busy} />
          {project.staff.proposals.map((item) =>
            item.state === "draft" ? (
              <ProposalForm
                key={`${item.id}:${item.version}`}
                proposal={item}
                run={run}
                busy={busy}
              />
            ) : (
              <section key={item.id} className="portal-panel">
                <p className="portal-kicker">
                  Version {item.version} · {item.state}
                </p>
                <h2>{item.body.title}</h2>
              </section>
            ),
          )}
        </>
      )}
    </div>
  );
}

function ProposalForm({
  proposal,
  run,
  busy,
}: {
  proposal?: Proposal;
  run: Run;
  busy: boolean;
}) {
  const path = proposal ? `/proposals/${proposal.id}` : "/proposals";
  const [dirty, setDirty] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = Object.fromEntries(new FormData(form)) as ProposalBody;
    if (
      await run(
        path,
        proposal ? "PUT" : "POST",
        proposal ? { body, expectedVersion: proposal.version } : { body },
        "Proposal draft saved.",
      )
    ) {
      if (!proposal) form.reset();
      setDirty(false);
    }
  }
  return (
    <form
      className="portal-panel portal-form"
      onSubmit={submit}
      onChange={() => setDirty(true)}
    >
      <h2>
        {proposal
          ? `Draft · Version ${proposal.version}`
          : "New proposal draft"}
      </h2>
      <label>
        Title
        <input
          name="title"
          required
          maxLength={200}
          defaultValue={proposal?.body.title}
        />
      </label>
      <label>
        Scope
        <textarea
          name="scope"
          required
          maxLength={8000}
          defaultValue={proposal?.body.scope}
        />
      </label>
      <label>
        Investment
        <input
          name="investment"
          required
          maxLength={200}
          defaultValue={proposal?.body.investment}
        />
      </label>
      <label>
        Timeline
        <input
          name="timeline"
          required
          maxLength={200}
          defaultValue={proposal?.body.timeline}
        />
      </label>
      <div className="portal-card-actions">
        <button className="portal-button secondary" disabled={busy}>
          Save draft
        </button>
        {proposal && (
          <button
            type="button"
            className="portal-button primary"
            disabled={busy || dirty}
            onClick={() =>
              void run(
                path + "/send",
                "PUT",
                { expectedVersion: proposal.version },
                "Proposal sent to the project portal.",
              )
            }
          >
            Send saved version
          </button>
        )}
      </div>
    </form>
  );
}

function StaffPreviews({
  project,
  run,
  busy,
  report,
}: {
  project: PortalProject;
  run: Run;
  busy: boolean;
  report: (message: string) => void;
}) {
  async function approve(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    let content: unknown;
    try {
      content = JSON.parse(String(values.get("snapshot")));
    } catch {
      report("Enter a valid approved-content JSON object.");
      return;
    }
    if (
      await run(
        "/approved-content",
        "POST",
        { content, permissionsVerified: values.has("rights") },
        "Preview content approved.",
      )
    )
      form.reset();
  }
  return (
    <div className="portal-stack">
      <section className="portal-panel portal-stack">
        <h2>Preview releases</h2>
        {project.staff?.previews.length === 0 && (
          <p>No rendered previews are available.</p>
        )}
        {project.staff?.previews.map((item) => (
          <article className="portal-list-item" key={item.id}>
            <strong>{item.name}</strong>
            <small>
              {item.released
                ? "Released"
                : item.published
                  ? "Pending release"
                  : "Awaiting publication"}
            </small>
            <button
              className="portal-button secondary"
              disabled={busy || !item.published}
              onClick={() => {
                const operation = item.released ? "revoke" : "release";
                void run(
                  `/previews/${operation}`,
                  "PUT",
                  { previewId: item.id },
                  item.released
                    ? "Preview release revoked."
                    : "Preview released.",
                );
              }}
            >
              {item.released ? "Revoke release" : "Release preview"}
            </button>
          </article>
        ))}
      </section>
      <form className="portal-panel portal-form" onSubmit={approve}>
        <h2>Approve preview content</h2>
        <label>
          Approved copy and asset manifest JSON
          <textarea name="snapshot" required rows={6} />
        </label>
        <label className="portal-check">
          <input type="checkbox" name="rights" required /> I verified the copy
          and each asset’s permission for preview use.
        </label>
        <button className="portal-button primary" disabled={busy}>
          Approve snapshot
        </button>
      </form>
    </div>
  );
}
