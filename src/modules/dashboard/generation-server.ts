import "server-only";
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
    await service.access(projectId);
    if (!demoEnabled()) return { enabled: false };
    const cursor = eventCursor.safeParse(
      new URL(request.url).searchParams.get("after") ?? "0",
    );
    if (!cursor.success) throw new DashboardError("INVALID_INPUT");
    return fixture.read(projectId, cursor.data);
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
    const { data, error } = await demoRpc(actor)("siteforge_workflow", {
      p_project: projectId,
    });
    if (error) throw new DashboardError("INTERNAL");
    if (!data) throw new DashboardError("NOT_FOUND");
    const approvedContentIds = new Set(
      projectWorkflow.parse(data).snapshots.map((snapshot) => snapshot.id),
    );
    return fixture.write({
      projectId,
      actor,
      command: command.data,
      key: key.data,
      approvedContentIds,
    });
  }, 202);
}
