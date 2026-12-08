import { expect, test } from "@playwright/test";

test("mobile clients can compare, preview, select, request revisions, and decide", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/portal/demo");
  await expect(
    page.getByRole("heading", { name: "Design concepts" }),
  ).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    390,
  );

  const concept = page
    .getByRole("article")
    .filter({ hasText: "Wild Stillness" });
  const opened = page.waitForEvent("popup");
  await concept.getByRole("link", { name: /View preview/ }).click();
  const preview = await opened;
  await expect(
    preview.getByRole("heading", { name: "Wild Stillness" }),
  ).toBeVisible();
  await preview.close();

  await concept.getByRole("button", { name: "Choose concept" }).click();
  await expect(
    concept.getByRole("button", { name: "Selected" }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Revisions" }).click();
  await page
    .getByLabel("What would you like to change?")
    .fill("Show the garden before the guest rooms.");
  await page.getByRole("button", { name: "Send request" }).click();
  await expect(
    page.getByText("Show the garden before the guest rooms."),
  ).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("Revision request sent.");

  await page.getByRole("button", { name: "Proposal", exact: true }).click();
  await page.getByRole("button", { name: "Approve proposal" }).click();
  await page.getByRole("button", { name: "Confirm approval" }).click();
  await expect(page.getByRole("status")).toHaveText("Proposal approved.");
  await expect(page.getByText("Version 1 · approved")).toBeVisible();
});

test("anonymous sessions receive no project data and cross-origin writes are denied", async ({
  request,
}) => {
  const path = "/api/v1/portal/ee9697fb-ad66-4faa-b450-9ddd44b3a12c";
  const read = await request.get(path);
  expect(read.status()).toBe(401);
  expect(read.headers()["cache-control"]).toBe("private, no-store");
  expect((await read.json()).error.code).toBe("UNAUTHENTICATED");

  const write = await request.put(path + "/selection", {
    headers: { origin: "https://unrelated.invalid" },
    data: { conceptId: "ecde3de9-67a1-45b8-a2c2-401e27f29d0d" },
  });
  expect(write.status()).toBe(403);
});
