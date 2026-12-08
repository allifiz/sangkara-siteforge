import { expect, it, vi } from "vitest";
import type { JobLease } from "../../contracts/jobs";
import { QueueError } from "./queue";
import { runPublication } from "./worker";

const uuid = (suffix: number) => `10000000-0000-4000-8000-00000000000${suffix}`;
const lease: JobLease = {
  id: uuid(1),
  token: uuid(2),
  expiresAt: new Date(Date.now() + 120_000).toISOString(),
  attempt: 1,
  request: {
    projectId: uuid(3),
    idempotencyKey: "fixture",
    schemaVersion: 1,
    payload: { kind: "publish_preview", previewId: uuid(4) },
  },
};
const input = {
  artifact: {
    projectId: uuid(3),
    conceptId: uuid(5),
    approvedContentId: uuid(6),
    artifactKey: "fixture.json",
    sha256: "a".repeat(64),
  },
  approvedContent: {
    schemaVersion: 1 as const,
    business: { name: "Fixture", offerings: [] },
    sections: [],
    assets: [],
  },
  deployment: null,
};
const deployment = {
  deploymentId: "fixture",
  url: "https://fixture.example.invalid",
};

it("checks durable state after an uncertain completion without publishing again", async () => {
  const queue = {
    publicationInput: vi.fn().mockResolvedValue(input),
    complete: vi.fn().mockRejectedValue(new QueueError("QUEUE_UNAVAILABLE")),
    state: vi.fn().mockResolvedValue("succeeded"),
    fail: vi.fn(),
  };
  const publisher = { publish: vi.fn().mockResolvedValue(deployment) };
  await expect(
    runPublication(
      queue,
      lease,
      publisher,
      async () => true,
      new AbortController().signal,
    ),
  ).resolves.toBe("committed");
  expect(queue.state).toHaveBeenCalledWith(lease.id);
  expect(publisher.publish).toHaveBeenCalledTimes(1);
  expect(queue.fail).not.toHaveBeenCalled();
});

it("requires permission before external publication", async () => {
  const queue = {
    publicationInput: vi.fn().mockResolvedValue(input),
    complete: vi.fn(),
    state: vi.fn(),
    fail: vi.fn(),
  };
  const publisher = { publish: vi.fn() };
  await runPublication(
    queue,
    lease,
    publisher,
    async () => false,
    new AbortController().signal,
  );
  expect(publisher.publish).not.toHaveBeenCalled();
  expect(queue.fail).toHaveBeenCalledWith(lease, {
    code: "ASSET_PERMISSION_REQUIRED",
    retryable: false,
  });
});
