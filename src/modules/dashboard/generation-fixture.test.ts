import { describe, expect, it } from "vitest";
import { createGenerationFixture } from "./generation-fixture";
import { generationCommand, type GenerationCommand } from "./generation-model";

const projectId = crypto.randomUUID();
const anotherProject = crypto.randomUUID();
const actor = crypto.randomUUID();
const snapshot = crypto.randomUUID();
const approvedContentIds = new Set([snapshot]);
const start = {
  action: "start",
  provider: "codex_cloud",
  approvedContentId: snapshot,
  conceptCount: 2,
} as const;

function setup(fail = false) {
  let now = Date.parse("2026-12-08T08:00:00Z");
  const fixture = createGenerationFixture(() => now, fail);
  return {
    advance(ms: number) {
      now += ms;
    },
    write(
      command: GenerationCommand,
      key = crypto.randomUUID() as string,
      project = projectId,
    ) {
      return fixture.write({
        projectId: project,
        actor,
        command,
        key,
        approvedContentIds,
      });
    },
    read(after = 0, project = projectId) {
      const view = fixture.read(project, after);
      if (!view.enabled) throw new Error("Fixture unavailable.");
      return view;
    },
  };
}

describe("fixture generation", () => {
  it.each([0, 4, 1.4])("rejects concept count %s", (conceptCount) => {
    expect(
      generationCommand.safeParse({ ...start, conceptCount }).success,
    ).toBe(false);
  });

  it("reconciles, projects only normalized cursor activity, and binds verification to a completed attempt", () => {
    const { read, write, advance } = setup();
    const { id } = write(start, "start");
    expect(write(start, "start").id).toBe(id);
    expect(() => write({ ...start, conceptCount: 1 }, "start")).toThrow(
      expect.objectContaining({ code: "CONFLICT" }),
    );
    expect(read().tasks[0]).toMatchObject({ state: "queued", conceptCount: 2 });
    expect(() => write(start, "another-request")).toThrow(
      expect.objectContaining({ code: "CONFLICT" }),
    );
    advance(3000);
    const first = read();
    const [attempt] = first.tasks[0].attempts;
    expect(attempt).toMatchObject({
      state: "reconciling",
      sessionObserved: true,
      verification: null,
    });
    expect(first.events.map((event) => event.stage)).toEqual([
      "turn_started",
      "working",
      "file_change",
    ]);
    expect(JSON.stringify(first)).not.toMatch(/threadId|baseCommit|verifiedAt/);
    expect(read(first.nextCursor).events).toEqual([]);
    advance(1000);
    expect(read(first.nextCursor).tasks[0].state).toBe("validating");
    advance(1500);
    const completed = read(first.nextCursor);
    expect(completed.events.map((event) => event.stage)).toEqual([
      "command",
      "turn_completed",
    ]);
    expect(completed.tasks[0].attempts[0]).toMatchObject({
      state: "succeeded",
      durationMs: 4500,
      verification: {
        source: { name: `siteforge/generation/${id}/${attempt.id}` },
        validation: {
          security: "passed",
          build: "passed",
          responsive: "passed",
        },
      },
    });
    expect(read(completed.nextCursor).events).toEqual([]);
    expect(read(999).reset).toBe(true);
    expect(read(999).events).toHaveLength(5);
  });

  it("isolates tasks, revisions, and snapshots by project", () => {
    const { write, read, advance } = setup();
    const { id } = write(start);
    expect(read(0, anotherProject).tasks).toEqual([]);
    expect(() =>
      write({ action: "cancel", taskId: id }, "cancel", anotherProject),
    ).toThrow(expect.objectContaining({ code: "NOT_FOUND" }));
    expect(() =>
      write({ ...start, approvedContentId: crypto.randomUUID() }),
    ).toThrow(expect.objectContaining({ code: "NOT_FOUND" }));
    advance(5500);
    expect(() =>
      write({ ...start, parentTaskId: id }, "revision", anotherProject),
    ).toThrow(expect.objectContaining({ code: "NOT_FOUND" }));
    write({ ...start, parentTaskId: id }, "revision");
    expect(read().tasks[0]).toMatchObject({
      parentTaskId: id,
      approvedContentId: snapshot,
    });
  });

  it("retains failed attempts and gives a retry a fresh attempt identity", () => {
    const { write, read, advance } = setup(true);
    const { id } = write(start);
    advance(2200);
    const [first] = read().tasks;
    expect(first).toMatchObject({ state: "failed", canRetry: true });
    write({ action: "retry", taskId: id });
    expect(read().tasks[0].attempts).toMatchObject([
      { state: "failed" },
      { number: 2, state: "queued" },
    ]);
    advance(5500);
    const { attempts } = read().tasks[0];
    expect(attempts[1].id).not.toBe(attempts[0].id);
    expect(attempts[1].state).toBe("succeeded");
  });

  it("treats queued cancellation and cancellation after start differently", () => {
    const { write, read, advance } = setup();
    const queued = write(start);
    write({ action: "cancel", taskId: queued.id });
    expect(read().tasks[0]).toMatchObject({
      state: "canceled",
      canRetry: false,
    });
    const running = write(start);
    advance(1200);
    write({ action: "cancel", taskId: running.id });
    expect(read().tasks[0]).toMatchObject({
      state: "cancel_requested",
      canRetry: false,
    });
    advance(1500);
    expect(read().tasks[0]).toMatchObject({
      state: "reconciling",
      canRetry: false,
    });
    expect(() => write({ action: "retry", taskId: running.id })).toThrow(
      expect.objectContaining({ code: "CONFLICT" }),
    );
    advance(4000);
    expect(read().tasks[0].state).toBe("succeeded");
  });
});
