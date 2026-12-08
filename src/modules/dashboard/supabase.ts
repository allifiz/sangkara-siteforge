import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { z } from "zod";
import { id, projectSummary } from "../../contracts/domain";
import { jobState } from "../../contracts/jobs";
import { getEnv } from "../../server/env";
import { DashboardError, pageSize, type DashboardStore } from "./service";

export async function dashboardClient() {
  const env = getEnv();
  if (env.mode !== "supabase") throw new DashboardError("INTERNAL");
  const jar = await cookies();
  return createServerClient(env.supabaseUrl, env.supabasePublishableKey, {
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (updates) => {
        for (const { name, value, options } of updates)
          jar.set(name, value, options);
      },
    },
  });
}

const fields = "id,name,source_kind,source_value,created_at,source_version";
const projectRow = z
  .object({
    id,
    name: z.string(),
    source_kind: z.enum(["manual", "website"]),
    source_value: z.string(),
    created_at: z.iso.datetime({ offset: true }),
    source_version: z.number(),
  })
  .transform((row) =>
    projectSummary.parse({
      id: row.id,
      name: row.name,
      createdAt: row.created_at.replace(/\+00:00$/, "Z"),
      sourceVersion: row.source_version,
      input:
        row.source_kind === "website"
          ? { kind: "website", url: row.source_value }
          : { kind: "manual", description: row.source_value },
    }),
  );
const jobRow = z.object({ id, state: jobState });

export function supabaseStore(
  client: Awaited<ReturnType<typeof dashboardClient>>,
): DashboardStore {
  return {
    async isStaff(userId) {
      const { data, error } = await client
        .from("staff_accounts")
        .select("user_id")
        .eq("user_id", userId)
        .maybeSingle();
      if (error) throw new DashboardError("INTERNAL");
      return data !== null;
    },
    async listProjects(after) {
      let query = client
        .from("projects")
        .select(fields)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(pageSize + 1);
      if (after)
        query = query.or(
          `created_at.lt.${after.createdAt},and(created_at.eq.${after.createdAt},id.lt.${after.id})`,
        );
      const { data, error } = await query;
      if (error) throw new DashboardError("INTERNAL");
      return projectRow.array().parse(data);
    },
    async getProject(id) {
      const { data, error } = await client
        .from("projects")
        .select(fields)
        .eq("id", id)
        .maybeSingle();
      if (error) throw new DashboardError("INTERNAL");
      return data === null ? null : projectRow.parse(data);
    },
    async createProject(_userId, project) {
      const { input } = project;
      const { data, error } = await client
        .rpc("dashboard_create_project", {
          project_name: project.name,
          intake_kind: input.kind,
          intake_value:
            input.kind === "website" ? input.url : input.description,
        })
        .single();
      if (error?.code === "42501") throw new DashboardError("FORBIDDEN");
      if (error?.code === "22023") throw new DashboardError("INVALID_INPUT");
      if (error) throw new DashboardError("INTERNAL");
      return projectRow.parse(data);
    },
    async getJob(id) {
      const { data, error } = await client
        .rpc("dashboard_job_status", { job_id: id })
        .maybeSingle();
      if (error) throw new DashboardError("INTERNAL");
      return data === null ? null : jobRow.parse(data);
    },
    async listJobs(projectId) {
      const { data, error } = await client.rpc("dashboard_project_jobs", {
        requested_project: projectId,
      });
      if (error) throw new DashboardError("INTERNAL");
      return jobRow.array().parse(data);
    },
  };
}
