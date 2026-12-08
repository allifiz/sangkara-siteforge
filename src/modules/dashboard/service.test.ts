import { describe, expect, it } from "vitest";
import { createFixtureWorkspace } from "./fixtures";
import { dashboardService, validateProject } from "./service";

const externalProject = "a053934f-605f-4ca9-940e-5ba0cd314323";
const externalJob = "29dcc72e-4262-4b37-9b83-94df91000fc3";
const manual = {
  name: "  Studio  ",
  input: { kind: "manual", description: "  A new website.  " },
};
const website = {
  name: "Gallery",
  input: { kind: "website", url: "https://gallery.example/" },
};

describe("dashboard intake", () => {
  it("trims manual intake and accepts website intake", () => {
    expect(validateProject(manual)).toEqual({
      name: "Studio",
      input: { kind: "manual", description: "A new website." },
    });
    expect(validateProject(website)).toEqual(website);
  });

  it.each([
    { ...manual, name: " " },
    { ...manual, input: { kind: "manual", description: " " } },
    ...[
      "ftp://example.com",
      "https://user@example.com",
      "https://example.com:8080/",
    ].map((url) => ({ ...website, input: { kind: "website", url } })),
  ])("rejects invalid intake %j", (input) => {
    expect(() => validateProject(input)).toThrow(
      expect.objectContaining({ code: "INVALID_INPUT" }),
    );
  });
});

describe("dashboard staff access", () => {
  const workspace = createFixtureWorkspace();

  function service(actor: string | null) {
    return dashboardService(
      { getUserId: async () => actor },
      workspace.store(actor),
    );
  }

  it.each([
    [null, "UNAUTHENTICATED"],
    ["client", "FORBIDDEN"],
  ])("rejects access for %s", async (actor, code) => {
    const dashboard = service(actor);
    const unread = () =>
      Promise.reject(new Error("body read before role check"));
    await expect(dashboard.list(null)).rejects.toMatchObject({ code });
    await expect(dashboard.create(unread)).rejects.toMatchObject({ code });
    await expect(dashboard.project(externalProject)).rejects.toMatchObject({
      code,
    });
    await expect(dashboard.job(externalJob)).rejects.toMatchObject({ code });
  });

  it("scopes project and job reads to staff membership", async () => {
    const dashboard = service(workspace.staffId);
    await expect(dashboard.project(externalProject)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(dashboard.jobs(externalProject)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(dashboard.job(externalJob)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      service(workspace.otherStaffId).job(externalJob),
    ).resolves.toEqual({ id: externalJob, state: "queued" });
  });

  it("creates the project with staff access and pages without overlaps", async () => {
    const empty = createFixtureWorkspace(false);
    const dashboard = dashboardService(
      { getUserId: async () => empty.staffId },
      empty.store(empty.staffId),
    );
    expect(await dashboard.list(null)).toEqual({ items: [], nextCursor: null });
    const created = await dashboard.create(async () => manual);
    await expect(dashboard.project(created.id)).resolves.toEqual(created);
    await expect(dashboard.jobs(created.id)).resolves.toEqual([]);
    await Promise.all(
      Array.from({ length: 20 }, () => dashboard.create(async () => website)),
    );
    const first = await dashboard.list(null);
    expect(first.nextCursor).toBeTruthy();
    const second = await dashboard.list(first.nextCursor);
    expect([
      first.items.length,
      second.items.length,
      second.nextCursor,
    ]).toEqual([20, 1, null]);
    expect(
      new Set([...first.items, ...second.items].map((project) => project.id))
        .size,
    ).toBe(21);
    await expect(dashboard.list("broken")).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
  });
});
