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

export function generationRead(request: Request, projectId: string) {
  return respond<GenerationView>(async (service) => {
    const { actor } = await service.access(projectId);
    if (!demoEnabled()) return { enabled: false };
    const cursor = eventCursor.safeParse(
      new URL(request.url).searchParams.get("after") ?? "0",
    );
    if (!cursor.success) throw new DashboardError("INVALID_INPUT");
    if (!durableDemoGenerationEnabled())
      return fixture.read(projectId, cursor.data);
    const { data, error } = await demoRpc()("siteforge_generation_dashboard", {
      p_actor: actor,
      p_project: projectId,
      p_after: cursor.data,
    });
    if (error) throw new DashboardError("INTERNAL");
    if (!data) throw new DashboardError("NOT_FOUND");
    return data as GenerationView;
  });
}

export function generationWrite(request: Request, projectId: string) {
  return respond(async (service) => {
    checkOrigin(request);
    const { actor } = await service.access(projectId);
    if (!demoEnabled()) throw new DashboardError("FORBIDDEN");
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
    const { data, error } = await demoRpc(actor)("siteforge_workflow", {
      p_project: projectId,
    });
    if (error) throw new DashboardError("INTERNAL");
    if (!data) throw new DashboardError("NOT_FOUND");
    const workflow = projectWorkflow.parse(data);
    const approvedContentIds = new Set(
      workflow.snapshots.map((snapshot) => snapshot.id),
    );
    if (durableDemoGenerationEnabled() && command.data.action === "start") {
      const { approvedContentId, parentTaskId, provider, conceptCount } =
        command.data;
      const concept = workflow.concepts[0];
      if (provider !== "codex_cloud" || conceptCount !== 1)
        throw new DashboardError("INVALID_INPUT");
      if (!concept || !approvedContentIds.has(approvedContentId))
        throw new DashboardError("NOT_FOUND");
      if (parentTaskId) {
        const parent = await demoGenerationStore.progress(
          actor,
          projectId,
          parentTaskId,
        );
        if (!parent) throw new DashboardError("NOT_FOUND");
        if (parent.state !== "succeeded") throw new DashboardError("CONFLICT");
      }
      try {
        const id = await demoGenerationStore.enqueue(
          actor,
          {
            projectId,
            approvedContentId,
            parentTaskId: parentTaskId ?? null,
            idempotencyKey: key.data,
            conceptId: concept.id,
          },
          mockGenerationSandbox,
        );
        if (!id) throw new DashboardError("NOT_FOUND");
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
