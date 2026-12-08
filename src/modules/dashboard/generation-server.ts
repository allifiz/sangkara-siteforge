import { createClient } from "@supabase/supabase-js";
import {
  readSandboxAssignment,
  requireSandboxStaging,
} from "../integrations/codex-cloud/sandbox-config";
import { PostgresGenerationStore } from "../integrations/codex-cloud/store";
import { dashboardClient } from "./supabase";
import { isSameOrigin } from "../../server/request-origin";
import "server-only";
import { after } from "next/server";
import {
  demoGenerationStore,
  drainDemoGeneration,
  durableDemoGenerationEnabled,
  mockGenerationSandbox,
} from "../mvp/demo-generation";
import { GenerationStoreError } from "../integrations/codex-cloud/store";
import { projectWorkflow } from "../../contracts/api";
import { enqueueJob } from "../../contracts/jobs";
import { demoEnabled, demoRpc } from "../mvp/demo";
import { createGenerationFixture } from "./generation-fixture";
import {
  eventCursor,
  generationCommand,
  type GenerationView,
} from "./generation-model";
import { checkOrigin, readProjectBody, respond } from "./server";
import { DashboardError } from "./service";

const fixture = createGenerationFixture(
  Date.now,
  process.env.SITEFORGE_GENERATION_FIXTURE_FAIL_FIRST === "true",
);

function liveDashboard(projectId: string) {
  if (process.env.SITEFORGE_CODEX_DASHBOARD_ENABLED !== "true") return null;
  const env = requireSandboxStaging(process.env);
  const assignment = readSandboxAssignment(process.env);
  if (assignment.projectId !== projectId) return null;
  const key = process.env.SITEFORGE_QUEUE_SERVICE_KEY;
  if (!key) throw new DashboardError("INTERNAL");
  const client = createClient(env.supabaseUrl, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (url, options) => fetch(url, { ...options, cache: "no-store" }),
    },
  });
  return { client, assignment, store: new PostgresGenerationStore(client) };
}

export function generationRead(request: Request, projectId: string) {
  return respond<GenerationView>(async (service) => {
    const { actor } = await service.access(projectId);
    const live = liveDashboard(projectId);
    if (!demoEnabled() && !live) return { enabled: false };
    const cursor = eventCursor.safeParse(
      new URL(request.url).searchParams.get("after") ?? "0",
    );
    if (!cursor.success) throw new DashboardError("INVALID_INPUT");
    if (!live && !durableDemoGenerationEnabled())
      return fixture.read(projectId, cursor.data);
    const client = live?.client ?? { rpc: demoRpc() };
    const { data, error } = await client.rpc("siteforge_generation_dashboard", {
      p_actor: actor,
      p_project: projectId,
      p_after: cursor.data,
    });
    if (error) throw new DashboardError("INTERNAL");
    if (!data) throw new DashboardError("NOT_FOUND");
    const view = data as Extract<GenerationView, { enabled: true }>;
    return live
      ? {
          ...view,
          liveSandbox: true,
          tasks: view.tasks.map((task) => ({ ...task, canCancel: false })),
        }
      : view;
  });
}

export function generationWrite(request: Request, projectId: string) {
  return respond(async (service) => {
    checkOrigin(request);
    const { actor } = await service.access(projectId);
    const live = liveDashboard(projectId);
    if (!demoEnabled() && !live) throw new DashboardError("FORBIDDEN");
    if (live && !isSameOrigin(request, process.env.PORTAL_APP_ORIGIN))
      throw new DashboardError("FORBIDDEN");
    const command = generationCommand.safeParse(await readProjectBody(request));
    const key = enqueueJob.shape.idempotencyKey.safeParse(
      request.headers.get("idempotency-key"),
    );
    if (!command.success || !key.success)
      throw new DashboardError("INVALID_INPUT");
    if (durableDemoGenerationEnabled() && command.data.action !== "start") {
      const { action, taskId } = command.data;
      if (action !== "cancel") throw new DashboardError("CONFLICT");
      if (!(await demoGenerationStore.cancel(actor, projectId, taskId)))
        throw new DashboardError("NOT_FOUND");
      return { id: taskId };
    }
    if (live && command.data.action !== "start")
      throw new DashboardError("FORBIDDEN");
    const source = live ? await dashboardClient() : { rpc: demoRpc(actor) };
    const { data, error } = await source.rpc("siteforge_workflow", {
      p_project: projectId,
    });
    if (error) throw new DashboardError("INTERNAL");
    if (!data) throw new DashboardError("NOT_FOUND");
    const workflow = projectWorkflow.parse(data);
    const approvedContentIds = new Set(
      workflow.snapshots.map((snapshot) => snapshot.id),
    );
    if (
      (live || durableDemoGenerationEnabled()) &&
      command.data.action === "start"
    ) {
      const store = live?.store ?? demoGenerationStore;
      const { approvedContentId, parentTaskId, provider, conceptCount } =
        command.data;
      const concept = workflow.concepts[0];
      if (provider !== "codex_cloud" || conceptCount !== 1)
        throw new DashboardError("INVALID_INPUT");
      if (!concept || !approvedContentIds.has(approvedContentId))
        throw new DashboardError("NOT_FOUND");
      if (parentTaskId) {
        const parent = await store.progress(actor, projectId, parentTaskId);
        if (!parent) throw new DashboardError("NOT_FOUND");
        if (parent.state !== "succeeded") throw new DashboardError("CONFLICT");
      }
      try {
        const id = await store.enqueue(
          actor,
          {
            projectId,
            approvedContentId,
            parentTaskId: parentTaskId ?? null,
            idempotencyKey: key.data,
            conceptId: concept.id,
          },
          live?.assignment ?? mockGenerationSandbox,
        );
        if (!id) throw new DashboardError("NOT_FOUND");
        if (!live)
          after(async () => {
            try {
              await drainDemoGeneration();
            } catch {
              console.error("Local mock generation worker failed.");
            }
          });
        return { id };
      } catch (error) {
        if (error instanceof GenerationStoreError && error.code === "CONFLICT")
          throw new DashboardError("CONFLICT");
        throw error;
      }
    }
    return fixture.write({
      projectId,
      actor,
      command: command.data,
      key: key.data,
      approvedContentIds,
    });
  }, 202);
}
