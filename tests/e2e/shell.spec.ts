import { expect, test } from "@playwright/test";

test("opens the application shell in headless Chromium", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Sangkara SiteForge" }),
  ).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    page.getByRole("heading", { name: "Sangkara SiteForge" }),
  ).toBeVisible();
});

test("serves the versioned liveness endpoint", async ({ request }) => {
  const response = await request.get("/api/v1/health");
  expect(response.ok()).toBe(true);
  expect(await response.json()).toEqual({ data: { status: "ok" } });
});
