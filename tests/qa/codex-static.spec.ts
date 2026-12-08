import { expect, test } from "@playwright/test";

const origin = "https://artifact.example.test";

test("sandbox policy allows approved styling and blocks active generated content", async ({
  page,
  context,
}) => {
  const requests: string[] = [];
  await context.route("**/*", async (route) => {
    const url = route.request().url();
    if (url !== origin + "/") {
      requests.push(url);
      await route.abort();
      return;
    }
    await route.fulfill({
      contentType: "text/html; charset=utf-8",
      headers: {
        "content-security-policy":
          "sandbox; default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        "cache-control": "private, no-store",
      },
      body: `<!doctype html><html lang="en">
        <meta name="viewport" content="width=device-width">
        <title>Independent artifact fixture</title>
        <style>
          @import url("https://assets.example.test/fixture.css");
          h1 { color: rgb(20, 40, 60); }
        </style>
        <main><h1>Independent artifact fixture</h1></main>
        <script>document.body.dataset.fixtureScriptRan = "true";</script>
        <script src="https://assets.example.test/fixture.js"></script>
      </html>`,
    });
  });
  await page.goto(origin);
  const heading = page.getByRole("heading", { level: 1 });
  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(heading).toBeVisible();
    await expect(heading).toHaveCSS("color", "rgb(20, 40, 60)");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
  }
  expect(
    await page.locator("body").getAttribute("data-fixture-script-ran"),
  ).toBeNull();
  expect(requests).toEqual([]);
});
