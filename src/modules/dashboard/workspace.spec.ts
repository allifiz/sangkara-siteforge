import { expect, test } from "@playwright/test";

test("creates a website project and reports success and empty job activity", async ({
  page,
}) => {
  await page.goto("/dashboard");
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "New project" })
    .click();
  await page.getByLabel("Project name").fill("Pagi Studio");
  await page.getByLabel("Website URL").fill("https://pagi.example/");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(
    page.getByRole("heading", { name: "Pagi Studio" }),
  ).toBeVisible();
  await expect(page.getByText("Project created successfully.")).toBeVisible();
  await expect(
    page.getByText("No jobs have been queued for this project."),
  ).toBeVisible();
  await page.getByRole("link", { name: "All projects" }).click();
  await expect(page.getByRole("link", { name: /Pagi Studio/ })).toBeVisible();
});

test("uses mobile navigation and creates a manual brief", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/dashboard");
  const nav = page.getByRole("navigation", { name: "Workspace navigation" });
  await nav.getByRole("link", { name: "New project" }).click();
  await page.getByRole("radio", { name: /Manual brief/ }).check();
  await page.getByLabel("Project name").fill("Kopi Pagi");
  await page
    .getByLabel("Business brief")
    .fill("A neighborhood café needs an online menu.");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(
    page.getByText("A neighborhood café needs an online menu."),
  ).toBeVisible();
  expect(
    await page.locator("body").evaluate((body) => body.scrollWidth),
  ).toBeLessThanOrEqual(360);
  await nav.getByRole("link", { name: "Projects", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Projects", exact: true }),
  ).toBeVisible();
});

test("shows loading, can recover from an error, and displays an empty directory", async ({
  page,
}) => {
  let reply: () => void = () => {};
  const blocked = new Promise<void>((resolve) => {
    reply = resolve;
  });
  await page.route(
    "**/api/v1/projects",
    (route) =>
      route.fulfill({ json: { data: { items: [], nextCursor: null } } }),
    { times: 1 },
  );
  // Playwright runs the most recently registered handler first.
  await page.route(
    "**/api/v1/projects",
    async (route) => {
      await blocked;
      await route.fulfill({
        status: 500,
        json: { error: { message: "Something went wrong." } },
      });
    },
    { times: 1 },
  );
  await page.goto("/dashboard");
  await expect(page.getByRole("status")).toHaveText("Loading projects…");
  reply();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Couldn’t load this view",
  );
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(
    page.getByRole("heading", { name: "Start your first project" }),
  ).toBeVisible();
});

test("displays only safe failed job status and rejects cross-project and cross-origin access", async ({
  page,
  request,
}) => {
  await page.goto("/dashboard");
  await page.getByRole("link", { name: /Dapur Sore/ }).click();
  await expect(page.getByText("Failed", { exact: true })).toBeVisible();
  const job = await request.get(
    "/api/v1/jobs/29dcc72e-4262-4b37-9b83-94df91000fc2",
  );
  expect(await job.json()).toEqual({
    data: { id: "29dcc72e-4262-4b37-9b83-94df91000fc2", state: "failed" },
  });
  expect(
    (
      await request.get("/api/v1/jobs/29dcc72e-4262-4b37-9b83-94df91000fc3")
    ).status(),
  ).toBe(404);
  expect(
    (
      await request.post("/api/v1/projects", {
        headers: { origin: "https://unrelated.example" },
        data: {},
      })
    ).status(),
  ).toBe(403);
});

test("keeps generation mutations disabled outside the integrated demo", async ({
  request,
  baseURL,
}) => {
  const url =
    "/api/v1/projects/a053934f-605f-4ca9-940e-5ba0cd314321/generation";
  const view = await request.get(url);
  expect(view.status()).toBe(200);
  expect(await view.json()).toEqual({ data: { enabled: false } });

  const write = await request.post(url, {
    headers: { origin: baseURL!, "idempotency-key": "disabled" },
    data: { action: "cancel", taskId: "a053934f-605f-4ca9-940e-5ba0cd314321" },
  });
  expect(write.status()).toBe(403);
});
