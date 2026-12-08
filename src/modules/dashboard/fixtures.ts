import type { ProjectSummary } from "../../contracts/domain";
import {
  DashboardError,
  pageSize,
  type DashboardStore,
  type JobStatus,
} from "./service";

const staffId = "1ed6711c-3be8-469d-ac92-9a025786cc51";
const otherStaffId = "1ed6711c-3be8-469d-ac92-9a025786cc52";
const sampleProjects: ProjectSummary[] = [
  {
    id: "a053934f-605f-4ca9-940e-5ba0cd314321",
    name: "Rumah Hening",
    input: { kind: "website", url: "https://rumah-hening.example/" },
    createdAt: "2026-12-08T05:30:00.000Z",
    sourceVersion: 1,
  },
  {
    id: "a053934f-605f-4ca9-940e-5ba0cd314322",
    name: "Dapur Sore",
    input: {
      kind: "manual",
      description:
        "A Jakarta catering studio looking for a simple way to share seasonal menus and collect event inquiries.",
    },
    createdAt: "2026-12-07T08:00:00.000Z",
    sourceVersion: 1,
  },
  {
    id: "a053934f-605f-4ca9-940e-5ba0cd314323",
    name: "Ruang Belajar",
    input: { kind: "website", url: "https://ruang-belajar.example/" },
    createdAt: "2026-12-04T04:00:00.000Z",
    sourceVersion: 1,
  },
];

export function createFixtureWorkspace(seed = true) {
  const projects = new Map(
    seed
      ? sampleProjects.map((project) => [
          project.id,
          {
            project,
            staff: project === sampleProjects[2] ? otherStaffId : staffId,
          },
        ])
      : [],
  );
  const jobs = new Map<string, JobStatus[]>([
    [
      sampleProjects[0].id,
      [{ id: "29dcc72e-4262-4b37-9b83-94df91000fc1", state: "succeeded" }],
    ],
    [
      sampleProjects[1].id,
      [{ id: "29dcc72e-4262-4b37-9b83-94df91000fc2", state: "failed" }],
    ],
    [
      sampleProjects[2].id,
      [{ id: "29dcc72e-4262-4b37-9b83-94df91000fc3", state: "queued" }],
    ],
  ]);

  return {
    staffId,
    otherStaffId,
    store(userId: string | null): DashboardStore {
      const visible = (projectId: string) =>
        projects.get(projectId)?.staff === userId;
      return {
        async isStaff(actor) {
          return (
            actor === userId && (actor === staffId || actor === otherStaffId)
          );
        },
        async listProjects(after) {
          return Array.from(projects.values(), ({ project }) => project)
            .filter(
              (project) =>
                visible(project.id) &&
                (!after ||
                  project.createdAt < after.createdAt ||
                  (project.createdAt === after.createdAt &&
                    project.id < after.id)),
            )
            .sort(
              (a, b) =>
                b.createdAt.localeCompare(a.createdAt) ||
                b.id.localeCompare(a.id),
            )
            .slice(0, pageSize + 1);
        },
        async getProject(id) {
          return visible(id) ? projects.get(id)!.project : null;
        },
        async createProject(actor, input) {
          if (!(await this.isStaff(actor)))
            throw new DashboardError("FORBIDDEN");
          const project = {
            ...input,
            id: crypto.randomUUID(),
            createdAt: new Date().toISOString(),
            sourceVersion: 1,
          };
          projects.set(project.id, { project, staff: actor });
          return project;
        },
        async listJobs(projectId) {
          return visible(projectId) ? (jobs.get(projectId) ?? []) : [];
        },
        async getJob(id) {
          for (const [projectId, entries] of jobs) {
            if (!visible(projectId)) continue;
            const found = entries.find((job) => job.id === id);
            if (found) return found;
          }
          return null;
        },
      };
    },
  };
}
