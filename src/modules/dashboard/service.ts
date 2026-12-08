import { z } from "zod";
import {
  createProject,
  id,
  type CreateProject,
  type ProjectSummary,
} from "../../contracts/domain";
import type { JobState } from "../../contracts/jobs";
import type { SessionReader } from "../../server/auth/session";

export interface JobStatus {
  id: string;
  state: JobState;
}
export interface ProjectKey {
  id: string;
  createdAt: string;
}
export const pageSize = 20;

export interface DashboardStore {
  isStaff(userId: string): Promise<boolean>;
  listProjects(after: ProjectKey | null): Promise<ProjectSummary[]>;
  getProject(id: string): Promise<ProjectSummary | null>;
  createProject(userId: string, data: CreateProject): Promise<ProjectSummary>;
  getJob(id: string): Promise<JobStatus | null>;
  listJobs(projectId: string): Promise<JobStatus[]>;
}

const errors = {
  INVALID_INPUT: [400, "Check the submitted values and try again."],
  UNAUTHENTICATED: [401, "Sign in to open your workspace."],
  CONFLICT: [409, "The generation request conflicts with the current state."],
  FORBIDDEN: [403, "This workspace requires staff access."],
  NOT_FOUND: [404, "The requested item could not be found."],
  INTERNAL: [500, "Something went wrong. Try again."],
} as const;

export class DashboardError extends Error {
  readonly status: number;
  constructor(readonly code: keyof typeof errors) {
    super(errors[code][1]);
    this.status = errors[code][0];
  }
}

const cursorSchema = z.object({ id, createdAt: z.iso.datetime() });

function decodeCursor(cursor: string | null): ProjectKey | null {
  if (cursor === null) return null;
  try {
    if (!/^[\w-]{1,256}$/.test(cursor)) throw new Error();
    return cursorSchema.parse(
      JSON.parse(Buffer.from(cursor, "base64url").toString()),
    );
  } catch {
    throw new DashboardError("INVALID_INPUT");
  }
}

export function validateProject(value: unknown): CreateProject {
  const parsed = createProject.safeParse(value);
  if (!parsed.success) throw new DashboardError("INVALID_INPUT");
  const project = parsed.data;
  if (project.input.kind === "website") {
    const url = new URL(project.input.url);
    if (
      !/^https?:\/\//i.test(project.input.url) ||
      url.username ||
      url.password ||
      (url.port && !["80", "443"].includes(url.port))
    ) {
      throw new DashboardError("INVALID_INPUT");
    }
  }
  return project;
}

export function dashboardService(
  session: SessionReader,
  store: DashboardStore,
) {
  async function staff() {
    const userId = await session.getUserId();
    if (!userId) throw new DashboardError("UNAUTHENTICATED");
    if (!(await store.isStaff(userId))) throw new DashboardError("FORBIDDEN");
    return userId;
  }

  async function access(projectId: string) {
    const actor = await staff();
    if (!id.safeParse(projectId).success)
      throw new DashboardError("INVALID_INPUT");
    const result = await store.getProject(projectId);
    if (!result) throw new DashboardError("NOT_FOUND");
    return { actor, project: result };
  }

  async function project(projectId: string) {
    return (await access(projectId)).project;
  }

  return {
    async list(cursor: string | null) {
      await staff();
      const rows = await store.listProjects(decodeCursor(cursor));
      const items = rows.slice(0, pageSize);
      const last = items.at(-1);
      const nextCursor =
        rows.length > pageSize && last
          ? Buffer.from(JSON.stringify(cursorSchema.parse(last))).toString(
              "base64url",
            )
          : null;
      return { items, nextCursor };
    },
    async create(readBody: () => Promise<unknown>) {
      const userId = await staff();
      return store.createProject(userId, validateProject(await readBody()));
    },
    project,
    access,
    async jobs(projectId: string) {
      await project(projectId);
      return store.listJobs(projectId);
    },
    async job(jobId: string) {
      await staff();
      if (!id.safeParse(jobId).success)
        throw new DashboardError("INVALID_INPUT");
      const result = await store.getJob(jobId);
      if (!result) throw new DashboardError("NOT_FOUND");
      return result;
    },
  };
}
