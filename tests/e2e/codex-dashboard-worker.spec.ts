import { expect, test } from "@playwright/test";

test("queues Codex mock work from the dashboard and reloads durable evidence", async ({
  page,
  browser,
  baseURL,
}) => {
  test.skip(
    process.env.SITEFORGE_LOCAL_DEMO !== "true" ||
      process.env.SITEFORGE_CODEX_CLOUD !== "mock",
  );
  const headers = { origin: baseURL! };
  const login = await page.request.post("/api/demo/session", {
    headers,
    form: { role: "staff" },
    maxRedirects: 0,
  });
  expect(login.status()).toBe(303);
  const created = await page.request.post("/api/v1/projects", {
    headers,
    data: {
      name: "Durable generation fixture",
      input: {
        kind: "manual",
        description: "A studio offering design workshops.",
      },
    },
  });
  expect(created.status()).toBe(201);
  const {
    data: { id },
  } = await created.json();
  const api = `/api/v1/projects/${id}/generation`;
  await page.goto(`/dashboard/${id}`);
  await page.getByRole("button", { name: "Analyze intake" }).click();
  await page.getByRole("button", { name: "Generate concepts" }).click();
  await page
    .getByRole("checkbox", { name: /Confirm content and asset rights/ })
    .check();
  await page.getByRole("button", { name: "Approve content" }).click();
  const manager = page.getByRole("region", { name: "Agent Manager" });
  const queued = page.waitForResponse(
    (reply) => reply.url().endsWith(api) && reply.request().method() === "POST",
  );
  await manager.getByRole("button", { name: "Queue generation" }).click();
  const accepted = await queued;
  expect(accepted.status(), await accepted.text()).toBe(202);
  const { data: task } = await accepted.json();
  await expect(
    manager.getByRole("heading", { name: "Fixture verification" }),
  ).toBeVisible();
  await expect(
    manager.getByRole("log").getByText("Agent work finished"),
  ).toBeVisible();

  const view = (await (await page.request.get(api)).json()).data;
  expect(view.durable).toBe(true);
  expect(view.tasks[0]).toMatchObject({ id: task.id, state: "succeeded" });
  const [attempt] = view.tasks[0].attempts;
  expect(attempt.verification.source.name).toBe(
    `siteforge/generation/${task.id}/${attempt.id}`,
  );
  expect(attempt.verification.validation).toMatchObject({
    policyVersion: "fixture-only-v1",
    security: "passed",
    build: "passed",
    responsive: "passed",
  });
  expect(view.events).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ taskId: task.id, stage: "turn_completed" }),
    ]),
  );
  expect(JSON.stringify(view)).not.toMatch(
    /threadId|thread_observed|artifactKey|storageKey/,
  );
  expect(
    (await (await page.request.get(`${api}?after=${view.nextCursor}`)).json())
      .data.events,
  ).toEqual([]);
  const job = await (await page.request.get(`/api/v1/jobs/${task.id}`)).json();
  expect(job.data.state).toBe("succeeded");

  await page.reload();
  await expect(
    manager.getByRole("log").getByText("Agent work finished"),
  ).toBeVisible();
  await expect(
    manager.getByRole("heading", { name: "Fixture verification" }),
  ).toBeVisible();

  const customer = await browser.newContext();
  try {
    await customer.request.post("/api/demo/session", {
      headers,
      form: { role: "client" },
      maxRedirects: 0,
    });
    expect((await customer.request.get(api)).status()).toBe(403);
  } finally {
    await customer.close();
  }
});
