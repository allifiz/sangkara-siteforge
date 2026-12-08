"use client";
import { ProjectPipeline } from "./pipeline";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useContext,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import type { ApiResult } from "../../contracts/api";
import type { CreateProject, ProjectSummary } from "../../contracts/domain";
import type { JobStatus } from "./service";
import { DashboardAuth } from "./shell";
import { useSerialPoll } from "./poll";

const projectsUrl = "/api/v1/projects";
type ProjectList = { items: ProjectSummary[]; nextCursor: string | null };
type Result<T> =
  { data: T; error?: never } | { data?: never; error: Error } | null;

class RequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...options });
  const payload = (await response.json()) as ApiResult<T>;
  if ("error" in payload)
    throw new RequestError(payload.error.message, response.status);
  if (!response.ok)
    throw new RequestError("Something went wrong. Try again.", response.status);
  return payload.data;
}

function useResource<T>(url: string) {
  const [result, setResult] = useState<Result<T>>(null);
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => {
    setResult(null);
    setAttempt((value) => value + 1);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    request<T>(url, { signal: controller.signal }).then(
      (data) => {
        if (!controller.signal.aborted) setResult({ data });
      },
      (error) => {
        if (!controller.signal.aborted) setResult({ error });
      },
    );
    return () => controller.abort();
  }, [url, attempt]);
  return { result, reload };
}

function Heading({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <header className="sf-heading">
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {action}
    </header>
  );
}

function Message({
  title,
  children,
  action,
  alert = false,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
  alert?: boolean;
}) {
  return (
    <section className="sf-message">
      <div role={alert ? "alert" : undefined}>
        <h2>{title}</h2>
        <p>{children}</p>
      </div>
      {action}
    </section>
  );
}

function Loading({ label }: { label: string }) {
  return (
    <div className="sf-loading" role="status">
      <span>{label}</span>
      <div aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
    </div>
  );
}

function SignIn({ failed = false }: { failed?: boolean }) {
  const enabled = useContext(DashboardAuth);
  const [status, setStatus] = useState(
    failed
      ? "This sign-in link could not be verified. Request a new link."
      : "",
  );
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = new FormData(event.currentTarget).get("email");
    setPending(true);
    setStatus("");
    try {
      const response = await fetch("/dashboard/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message);
      setSent(true);
    } catch (error) {
      setStatus(
        error instanceof Error
          ? error.message
          : "Could not request a sign-in link.",
      );
    } finally {
      setPending(false);
    }
  }

  if (!enabled)
    return (
      <Message title="Sign in required">
        Staff access is required. Sign-in is unavailable in this environment.
      </Message>
    );
  if (sent)
    return (
      <Message title="Check your email">
        If your account is registered, you’ll receive a sign-in link. Open it in
        this browser to continue.
      </Message>
    );
  return (
    <form className="sf-panel sf-form" onSubmit={submit}>
      <h2>Sign in with your work email</h2>
      <label htmlFor="sf-email">Email address</label>
      <input
        id="sf-email"
        name="email"
        type="email"
        autoComplete="email"
        required
        maxLength={254}
      />
      {status && (
        <p className="sf-notice sf-error" role="alert">
          {status}
        </p>
      )}
      <button className="sf-button" disabled={pending}>
        {pending ? "Sending…" : "Email me a sign-in link"}
      </button>
    </form>
  );
}

function Failure({
  error,
  retry,
  signInFailed,
}: {
  error: Error;
  retry: () => void;
  signInFailed?: boolean;
}) {
  const status = error instanceof RequestError ? error.status : 0;
  if (status === 401) return <SignIn failed={signInFailed} />;
  if (status === 403)
    return (
      <Message title="Staff access required" alert>
        Ask your workspace administrator to check your access.
      </Message>
    );
  if (status === 404)
    return (
      <Message
        title="Project unavailable"
        alert
        action={
          <Link className="sf-button secondary" href="/dashboard">
            Back to projects
          </Link>
        }
      >
        This project could not be found in your workspace.
      </Message>
    );
  return (
    <Message
      title="Couldn’t load this view"
      alert
      action={
        <button className="sf-button secondary" onClick={retry}>
          Try again
        </button>
      }
    >
      Check your connection and try again.
    </Message>
  );
}

const date = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeZone: "Asia/Jakarta",
});

function projectSource(project: ProjectSummary) {
  return project.input.kind === "website"
    ? new URL(project.input.url).hostname
    : project.input.description;
}

export function Projects({ signInFailed }: { signInFailed: boolean }) {
  const { result, reload } = useResource<ProjectList>(projectsUrl);
  return (
    <>
      <Heading
        title="Projects"
        description="Manage website redesigns from the first brief."
        action={
          result?.data && (
            <Link className="sf-button" href="/dashboard/new">
              <span aria-hidden="true">＋</span> New project
            </Link>
          )
        }
      />
      {!result && <Loading label="Loading projects…" />}
      {result?.error && (
        <Failure
          error={result.error}
          retry={reload}
          signInFailed={signInFailed}
        />
      )}
      {result?.data && <ProjectTable initial={result.data} />}
    </>
  );
}

function ProjectTable({ initial }: { initial: ProjectList }) {
  const [page, setPage] = useState(initial);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const search = query.trim().toLocaleLowerCase();
  const searchLabel = page.nextCursor
    ? "Search loaded projects"
    : "Search projects";
  const visible = page.items.filter((project) =>
    [project.name, projectSource(project)].some((text) =>
      text.toLocaleLowerCase().includes(search),
    ),
  );

  async function loadMore() {
    if (!page.nextCursor || loading) return;
    setLoading(true);
    setFailed(false);
    try {
      const next = await request<ProjectList>(
        `${projectsUrl}?cursor=${encodeURIComponent(page.nextCursor)}`,
      );
      setPage((current) => ({
        items: [...current.items, ...next.items],
        nextCursor: next.nextCursor,
      }));
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  if (!page.items.length)
    return (
      <Message
        title="Start your first project"
        action={
          <Link className="sf-button" href="/dashboard/new">
            Create a project
          </Link>
        }
      >
        Add an existing website or enter a business brief to start a redesign.
      </Message>
    );

  return (
    <section className="sf-panel" aria-labelledby="sf-directory">
      <div className="sf-toolbar">
        <div>
          <h2 id="sf-directory">Project directory</h2>
          <p aria-live="polite">
            {search
              ? `${visible.length} matching`
              : `${page.items.length} ${page.nextCursor ? "loaded" : page.items.length === 1 ? "project" : "projects"}`}
          </p>
        </div>
        <label className="sf-search">
          <span className="sf-sr">{searchLabel}</span>
          <input
            type="search"
            placeholder={searchLabel}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
      </div>
      {visible.length ? (
        <>
          <div className="sf-tablehead" aria-hidden="true">
            <span>Project</span>
            <span>Intake</span>
            <span>Created</span>
            <span />
          </div>
          <ul className="sf-rows">
            {visible.map((project) => (
              <li key={project.id}>
                <Link className="sf-row" href={`/dashboard/${project.id}`}>
                  <span className="sf-rowname">
                    <span className="sf-monogram" aria-hidden="true">
                      {project.name.trim().slice(0, 1).toLocaleUpperCase()}
                    </span>
                    <span>
                      <strong>{project.name}</strong>
                      <small>{projectSource(project)}</small>
                    </span>
                  </span>
                  <span>
                    <span className="sf-tag">
                      {project.input.kind === "website"
                        ? "Website"
                        : "Manual brief"}
                    </span>
                  </span>
                  <time dateTime={project.createdAt}>
                    {date.format(new Date(project.createdAt))}
                  </time>
                  <span aria-hidden="true" className="sf-arrow" />
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <Message
          title="No matching projects"
          action={
            <button
              className="sf-button secondary"
              onClick={() => setQuery("")}
            >
              Clear search
            </button>
          }
        >
          Try a different project name or source.
        </Message>
      )}
      {page.nextCursor && (
        <div className="sf-panel-footer">
          {failed && (
            <p role="alert" className="sf-error">
              Couldn’t load more projects. Try again.
            </p>
          )}
          <button
            className="sf-button secondary"
            disabled={loading}
            onClick={loadMore}
          >
            {loading ? "Loading…" : failed ? "Retry" : "Load more projects"}
          </button>
        </div>
      )}
    </section>
  );
}

export function NewProject() {
  const { result, reload } = useResource<ProjectList>(projectsUrl);
  return (
    <>
      <Link href="/dashboard" className="sf-back">
        ← All projects
      </Link>
      <Heading
        title="New project"
        description="Choose how you want to capture the starting point for this redesign."
      />
      {!result && <Loading label="Checking workspace access…" />}
      {result?.error && <Failure error={result.error} retry={reload} />}
      {result?.data && <IntakeForm />}
    </>
  );
}

function IntakeForm() {
  const router = useRouter();
  const [kind, setKind] = useState<CreateProject["input"]["kind"]>("website");
  const [url, setUrl] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const name = String(new FormData(event.currentTarget).get("name")).trim();
    if (!name || (kind === "manual" && !description.trim())) {
      setError("Enter a project name and complete the selected intake.");
      return;
    }
    if (kind === "website") {
      try {
        const address = new URL(url);
        if (
          !["http:", "https:"].includes(address.protocol) ||
          address.username ||
          address.password ||
          (address.port && !["80", "443"].includes(address.port))
        )
          throw new Error();
      } catch {
        setError(
          "Enter a public HTTP or HTTPS website address without credentials or a custom port.",
        );
        return;
      }
    }
    setPending(true);
    const body: CreateProject = {
      name,
      input: kind === "website" ? { kind, url } : { kind, description },
    };
    try {
      const project = await request<ProjectSummary>(projectsUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      router.push(`/dashboard/${project.id}?created=1`);
    } catch (cause) {
      setError(
        cause instanceof RequestError
          ? cause.message
          : "Couldn’t confirm project creation. Check Projects before trying again.",
      );
      setPending(false);
    }
  }

  return (
    <form className="sf-panel sf-form" onSubmit={submit}>
      <fieldset disabled={pending} className="sf-fields">
        <div>
          <label htmlFor="sf-name">Project name</label>
          <input
            id="sf-name"
            name="name"
            required
            maxLength={200}
            placeholder="e.g. Rumah Hening"
          />
        </div>
        <fieldset className="sf-intake">
          <legend>Intake method</legend>
          <div>
            <label>
              <input
                type="radio"
                name="kind"
                checked={kind === "website"}
                onChange={() => setKind("website")}
              />
              <span>
                <strong>Existing website</strong>
                <small>Start with a public URL.</small>
              </span>
            </label>
            <label>
              <input
                type="radio"
                name="kind"
                checked={kind === "manual"}
                onChange={() => setKind("manual")}
              />
              <span>
                <strong>Manual brief</strong>
                <small>Describe the business and its goals.</small>
              </span>
            </label>
          </div>
        </fieldset>
        {kind === "website" ? (
          <div>
            <label htmlFor="sf-url">Website URL</label>
            <input
              id="sf-url"
              type="url"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              required
              maxLength={2048}
              placeholder="https://example.com"
            />
          </div>
        ) : (
          <div>
            <label htmlFor="sf-brief">Business brief</label>
            <textarea
              id="sf-brief"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              required
              maxLength={10000}
              rows={7}
              placeholder="What does the business offer, who does it serve, and what should the website achieve?"
            />
          </div>
        )}
      </fieldset>
      {error && (
        <p className="sf-notice sf-error" role="alert">
          {error}
        </p>
      )}
      {pending && <p role="status">Creating your project…</p>}
      <div className="sf-form-actions">
        <button className="sf-button" disabled={pending}>
          {pending ? "Creating…" : "Create project"}
        </button>
        <Link href="/dashboard" className="sf-button secondary">
          Cancel
        </Link>
      </div>
    </form>
  );
}

const jobLabels = {
  queued: "Queued",
  running: "Running",
  succeeded: "Completed",
  failed: "Failed",
};

function ProjectJobs({
  url,
  enqueueVersion,
}: {
  url: string;
  enqueueVersion: number;
}) {
  const [jobs, setJobs] = useState<JobStatus[]>();
  const [failed, setFailed] = useState(false);
  const load = useCallback(
    async (signal: AbortSignal) => {
      try {
        const { items } = await request<{ items: JobStatus[] }>(url, {
          signal,
        });
        if (signal.aborted) return null;
        setJobs(items);
        setFailed(false);
        return items.some(
          (item) => item.state === "queued" || item.state === "running",
        )
          ? 1000
          : null;
      } catch (error) {
        if (signal.aborted) return null;
        setFailed(true);
        if (
          error instanceof RequestError &&
          [401, 403, 404].includes(error.status)
        ) {
          setJobs(undefined);
          return null;
        }
        return 4000;
      }
    },
    [url],
  );
  const reload = useSerialPoll(load);
  useEffect(() => {
    if (enqueueVersion > 0) reload();
  }, [enqueueVersion, reload]);
  return (
    <section className="sf-panel">
      <div className="sf-toolbar">
        <div>
          <h2>Job activity</h2>
          <p>Latest processing status for this project.</p>
        </div>
        <button
          className="sf-button secondary"
          onClick={reload}
          disabled={!jobs && !failed}
        >
          {failed ? "Retry" : "Refresh"}
        </button>
      </div>
      {!jobs && !failed && <Loading label="Loading job status…" />}
      {failed && (
        <p className="sf-job-empty sf-error" role="alert">
          Couldn’t load job activity. Try again.
        </p>
      )}
      {jobs &&
        (jobs.length ? (
          <ul className="sf-job-list">
            {jobs.map((job) => (
              <li key={job.id}>
                <span>
                  Job <code>{job.id}</code>
                </span>
                <span className="sf-tag" data-state={job.state}>
                  {jobLabels[job.state]}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="sf-job-empty">
            No jobs have been queued for this project.
          </p>
        ))}
    </section>
  );
}

export function ProjectDetail({
  id,
  created,
  demo,
}: {
  id: string;
  created?: boolean;
  demo: boolean;
}) {
  const url = `${projectsUrl}/${encodeURIComponent(id)}`;
  const { result, reload } = useResource<ProjectSummary>(url);
  const project = result?.data;
  const [enqueueVersion, setEnqueueVersion] = useState(0);
  const onEnqueued = useCallback(
    () => setEnqueueVersion((version) => version + 1),
    [],
  );
  return (
    <>
      <Link href="/dashboard" className="sf-back">
        ← All projects
      </Link>
      <Heading title={project?.name ?? "Project details"} />
      {!result && <Loading label="Loading project…" />}
      {result?.error && <Failure error={result.error} retry={reload} />}
      {project && (
        <div className="sf-detail">
          {created && (
            <p role="status" className="sf-notice">
              Project created successfully.
            </p>
          )}
          <section className="sf-panel sf-source">
            <h2>Project intake</h2>
            <dl>
              <div>
                <dt>Method</dt>
                <dd>
                  {project.input.kind === "website"
                    ? "Existing website"
                    : "Manual brief"}
                </dd>
              </div>
              <div>
                <dt>Created</dt>
                <dd>
                  <time dateTime={project.createdAt}>
                    {date.format(new Date(project.createdAt))}
                  </time>
                </dd>
              </div>
              <div>
                <dt>Source version</dt>
                <dd>{project.sourceVersion}</dd>
              </div>
            </dl>
            <div className="sf-source-value">
              <h3>
                {project.input.kind === "website"
                  ? "Website URL"
                  : "Business brief"}
              </h3>
              <p>
                {project.input.kind === "website"
                  ? project.input.url
                  : project.input.description}
              </p>
            </div>
          </section>
          <ProjectPipeline id={id} demo={demo} onEnqueued={onEnqueued} />
          <ProjectJobs url={`${url}/jobs`} enqueueVersion={enqueueVersion} />
        </div>
      )}
    </>
  );
}
