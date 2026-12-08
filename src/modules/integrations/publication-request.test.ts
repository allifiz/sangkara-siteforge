import { expect, it, vi } from "vitest";
import { enqueuePublicationRequest } from "./publication-request";
import { QueueError } from "./queue";

const project = "10000000-0000-4000-8000-000000000001";
const actor = "10000000-0000-4000-8000-000000000002";
const previewId = "10000000-0000-4000-8000-000000000003";
const jobId = "10000000-0000-4000-8000-000000000004";

function request(origin = "https://studio.example") {
  return new Request(`https://studio.example/api/v1/publishing/${project}`, {
    method: "POST",
    headers: { origin, "idempotency-key": "publish-fixture" },
    body: JSON.stringify({ previewId }),
  });
}

it("passes the verified actor and project-scoped payload to the atomic enqueue", async () => {
  const enqueuePublication = vi.fn().mockResolvedValue(jobId);
  const response = await enqueuePublicationRequest(request(), project, {
    session: async () => ({ getUserId: async () => actor }),
    queue: () => ({ enqueuePublication }),
  });
  expect(response.status).toBe(202);
  expect(await response.json()).toEqual({ data: { jobId } });
  expect(enqueuePublication).toHaveBeenCalledWith(actor, {
    projectId: project,
    schemaVersion: 1,
    idempotencyKey: "publish-fixture",
    payload: { kind: "publish_preview", previewId },
  });
});

it("rejects cross-origin and anonymous requests before creating a queue", async () => {
  const dependencies = {
    session: async () => ({ getUserId: async () => null }),
    queue: vi.fn(),
  };
  expect(
    (
      await enqueuePublicationRequest(
        request("https://other.example"),
        project,
        dependencies,
      )
    ).status,
  ).toBe(403);
  expect(
    (await enqueuePublicationRequest(request(), project, dependencies)).status,
  ).toBe(401);
  expect(dependencies.queue).not.toHaveBeenCalled();
});

it("returns bounded errors for inaccessible previews and idempotency conflicts", async () => {
  const enqueuePublication = vi
    .fn()
    .mockResolvedValueOnce(null)
    .mockRejectedValueOnce(new QueueError("CONFLICT"));
  const dependencies = {
    session: async () => ({ getUserId: async () => actor }),
    queue: () => ({ enqueuePublication }),
  };
  expect(
    (await enqueuePublicationRequest(request(), project, dependencies)).status,
  ).toBe(404);
  expect(
    (await enqueuePublicationRequest(request(), project, dependencies)).status,
  ).toBe(409);
});
