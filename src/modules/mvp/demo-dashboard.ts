import { projectSummary } from "../../contracts/domain";
import { pageSize, type DashboardStore } from "../dashboard/service";
import { demoClient, demoDatabase } from "./demo";

type Row = {
  id: string;
  name: string;
  source_kind: string;
  source_value: string;
  created_at: Date;
  source_version: number;
};
function project(row: Row) {
  return projectSummary.parse({
    id: row.id,
    name: row.name,
    createdAt: row.created_at.toISOString(),
    sourceVersion: row.source_version,
    input:
      row.source_kind === "website"
        ? { kind: "website", url: row.source_value }
        : { kind: "manual", description: row.source_value },
  });
}

export function demoDashboard(actor: string | null): DashboardStore {
  async function query<T>(sql: string, params: unknown[]) {
    const db = await demoDatabase();
    return db.transaction(async (tx) => {
      await tx.exec("set local role authenticated");
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [
        actor ?? "",
      ]);
      return (await tx.query<T>(sql, params)).rows;
    });
  }
  return {
    async isStaff(id) {
      return (
        (
          await query(
            "select user_id from public.staff_accounts where user_id = $1",
            [id],
          )
        ).length === 1
      );
    },
    async listProjects(after) {
      return (
        await query<Row>(
          `select * from public.projects where $1::timestamptz is null or
        (created_at, id) < ($1::timestamptz, $2::uuid) order by created_at desc, id desc limit $3`,
          [after?.createdAt ?? null, after?.id ?? null, pageSize + 1],
        )
      ).map(project);
    },
    async getProject(id) {
      const [row] = await query<Row>(
        "select * from public.projects where id = $1",
        [id],
      );
      return row ? project(row) : null;
    },
    async createProject(_actor, input) {
      const value =
        input.input.kind === "manual"
          ? input.input.description
          : input.input.url;
      const [row] = await query<Row>(
        "select * from public.dashboard_create_project($1, $2, $3)",
        [input.name, input.input.kind, value],
      );
      await (
        await demoDatabase()
      ).query("insert into public.project_members values ($1, $2, 'client')", [
        row.id,
        demoClient,
      ]);
      return project(row);
    },
    async getJob(id) {
      const [row] = await query<
        Awaited<ReturnType<DashboardStore["listJobs"]>>[number]
      >("select * from public.dashboard_job_status($1)", [id]);
      return row ?? null;
    },
    listJobs(id) {
      return query("select * from public.dashboard_project_jobs($1)", [id]);
    },
  };
}
