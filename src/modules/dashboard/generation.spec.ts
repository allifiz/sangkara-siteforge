import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";

async function signIn(
  request: APIRequestContext,
  origin: string,
  role: "staff" | "client",
) {
  const response = await request.post("/api/demo/session", {
    form: { role },
    headers: { origin },
    maxRedirects: 0,
  });
  expect(response.status()).toBe(303);
}

async function project(
  request: APIRequestContext,
  origin: string,
  name: string,
) {
  const response = await request.post("/api/v1/projects", {
    headers: { origin },
    data: {
      name,
      input: {
        kind: "manual",
        description:
          "A small studio offering design workshops and private classes.",
      },
    },
  });
  expect(response.status()).toBe(201);
  return (await response.json()).data.id as string;
}

async function approve(page: Page) {
  await page
    .getByRole("checkbox", { name: /Confirm content and asset rights/ })
    .check();
  await page.getByRole("button", { name: "Approve content" }).click();
  await expect(
    page.getByRole("button", { name: "Queue generation" }),
  ).toBeEnabled();
}

test("refreshes jobs after enqueue and supports structured approval across viewport widths", async ({
  page,
  baseURL,
}) => {
  const origin = baseURL!;
  await signIn(page.request, origin, "staff");
  const id = await project(page.request, origin, "Structured approval fixture");
  await page.goto(`/dashboard/${id}`);
  const jobs = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Job activity" }) });
  await expect(
    jobs.getByText("No jobs have been queued for this project."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Analyze intake" }).click();
  await expect(jobs.getByText("Completed", { exact: true })).toBeVisible();
  const checkbox = page.getByRole("checkbox", {
    name: /Confirm content and asset rights/,
  });
  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await checkbox.focus();
    await page.keyboard.press("Space");
    await expect(checkbox).toBeChecked();
    await page.keyboard.press("Space");
    await expect(checkbox).not.toBeChecked();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  await checkbox.check();
  await page.getByRole("textbox", { name: "Business name" }).fill(" ");
  await expect(checkbox).not.toBeChecked();
  await checkbox.check();
  await page.getByRole("button", { name: "Approve content" }).click();
  await expect(
    page.getByText(/Verify the rights, enter a business name/),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Queue generation" }),
  ).toBeDisabled();
  await page
    .getByRole("textbox", { name: "Business name" })
    .fill("Workshop Studio");
  await approve(page);
});

test("retries a known failed attempt, reconnects from its cursor and creates a revision", async ({
  page,
  baseURL,
}) => {
  const origin = baseURL!;
  await signIn(page.request, origin, "staff");
  const id = await project(page.request, origin, "Generation history fixture");
  await page.goto(`/dashboard/${id}`);
  await page.getByRole("button", { name: "Analyze intake" }).click();
  await approve(page);

  const manager = page.getByRole("region", { name: "Agent Manager" });
  await expect(
    manager.getByRole("radio", { name: /Codex Cloud/ }),
  ).toBeChecked();
  await manager.getByLabel("Website concepts").selectOption("2");
  await manager.getByRole("button", { name: "Queue generation" }).click();
  await expect(
    manager.getByRole("button", { name: "Retry generation" }),
  ).toBeVisible();
  const log = manager.getByRole("log");
  await expect(log.getByText("Agent work failed")).toHaveCount(1);

  const generation = `**/api/v1/projects/${id}/generation?after=*`;
  let lostCursor = 0;
  await page.route(
    generation,
    async (route) => {
      lostCursor = Number(
        new URL(route.request().url()).searchParams.get("after"),
      );
      await route.abort("failed");
    },
    { times: 1 },
  );
  await manager.getByRole("button", { name: "Retry generation" }).click();
  await expect(manager.getByRole("alert")).toContainText(
    "Activity connection interrupted",
  );
  expect(lostCursor).toBeGreaterThan(0);
  const resumed = page.waitForRequest((request) =>
    request.url().includes(`/generation?after=${lostCursor}`),
  );
  await manager.getByRole("button", { name: "Reconnect" }).click();
  await resumed;
  await expect(
    manager.getByText("Reconciling", { exact: true }).first(),
  ).toBeVisible();
  await expect(
    manager.getByRole("heading", { name: "Fixture verification" }),
  ).toBeVisible();
  await expect(
    manager
      .getByRole("list", { name: "Verification results" })
      .getByText("passed"),
  ).toHaveCount(3);
  await expect(
    manager.getByRole("heading", { name: /^Attempt [12]$/ }),
  ).toHaveCount(2);
  await expect(log.getByText("Agent work failed")).toHaveCount(1);
  await expect(log.getByText("Agent work finished")).toHaveCount(1);
  await expect(manager.getByText("Verified commit")).toBeVisible();
  await expect(manager.getByText("Agent session").first()).toBeVisible();
  const parent = await (
    await page.request.get(`/api/v1/projects/${id}/generation`)
  ).json();
  expect(JSON.stringify(parent)).not.toMatch(
    /threadId|thread_observed|stdout|stderr/,
  );

  await manager.getByRole("button", { name: "Start revision" }).click();
  await manager.getByRole("radio", { name: /Quick Generate/ }).check();
  await manager.getByLabel("Website concepts").selectOption("1");
  await manager.getByRole("button", { name: "Queue revision" }).click();
  await expect(
    manager.getByRole("button", { name: /Quick Generate.*1 concept/ }),
  ).toBeVisible();
  await expect(
    manager.getByRole("button", { name: parent.data.tasks[0].id }),
  ).toBeVisible();
  await manager.getByRole("button", { name: parent.data.tasks[0].id }).click();
  await expect(
    manager.getByRole("heading", { name: "Fixture verification" }),
  ).toBeVisible();
});

test("scopes history and commands and records cancellation without claiming a remote result", async ({
  browser,
  page,
  baseURL,
}) => {
  const origin = baseURL!;
  await signIn(page.request, origin, "staff");
  const id = await project(page.request, origin, "Cancellation fixture");
  const other = await project(page.request, origin, "Separate project");
  const url = `/api/v1/projects/${id}/generation`;
  const otherUrl = `/api/v1/projects/${other}/generation`;
  await page.goto(`/dashboard/${id}`);
  await page.getByRole("button", { name: "Analyze intake" }).click();
  await approve(page);
  const {
    data: { snapshots },
  } = await (await page.request.get(`/api/v1/projects/${id}/workflow`)).json();
  const start = {
    action: "start",
    provider: "quick_generate",
    conceptCount: 1,
    approvedContentId: snapshots[0].id,
  };
  const headers = { origin, "idempotency-key": "start-fixture" };
  expect(
    (await page.request.post(otherUrl, { headers, data: start })).status(),
  ).toBe(404);
  expect(
    (
      await page.request.post(url, {
        headers,
        data: { ...start, conceptCount: 4 },
      })
    ).status(),
  ).toBe(400);
  const started = await page.request.post(url, { headers, data: start });
  expect(started.status()).toBe(202);
  const {
    data: { id: taskId },
  } = await started.json();

  const cancel = { action: "cancel", taskId };
  const cancelHeaders = { origin, "idempotency-key": "cancel-fixture" };
  expect(
    (
      await page.request.post(otherUrl, {
        headers: cancelHeaders,
        data: cancel,
      })
    ).status(),
  ).toBe(404);
  expect(
    (
      await page.request.post(url, {
        headers: { ...cancelHeaders, origin: "https://example.invalid" },
        data: cancel,
      })
    ).status(),
  ).toBe(403);
  expect(
    (
      await page.request.post(url, { headers: cancelHeaders, data: cancel })
    ).status(),
  ).toBe(202);
  const own = await (await page.request.get(url)).json();
  expect(["canceled", "cancel_requested"]).toContain(own.data.tasks[0].state);
  const separate = await (await page.request.get(otherUrl)).json();
  expect(separate.data.tasks).toEqual([]);

  const customer = await browser.newContext();
  try {
    expect((await customer.request.get(url)).status()).toBe(401);
    await signIn(customer.request, origin, "client");
    expect((await customer.request.get(url)).status()).toBe(403);
    expect(
      (
        await customer.request.post(url, {
          headers: cancelHeaders,
          data: cancel,
        })
      ).status(),
    ).toBe(403);
  } finally {
    await customer.close();
  }
});
