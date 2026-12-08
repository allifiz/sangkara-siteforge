import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

test("captures all fixture concepts across three viewport sizes", async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  const directory = process.env.SITEFORGE_DESIGN_DEMO_DIR;
  if (!directory) throw new Error("Set SITEFORGE_DESIGN_DEMO_DIR");
  const files = (await readdir(directory))
    .filter((file) => file.endsWith(".html") && file !== "index.html")
    .sort();
  expect(files).toHaveLength(18);
  for (const file of files) {
    const html = await readFile(join(directory, file), "utf8");
    const url = `https://preview.test/${file}`;
    await page.route(url, (route) =>
      route.fulfill({ contentType: "text/html; charset=utf-8", body: html }),
    );
    await page.goto(url);
    for (const width of [320, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
      await page.screenshot({
        path: testInfo.outputPath(`${file.slice(0, -5)}-${width}.png`),
        fullPage: true,
        animations: "disabled",
      });
    }
  }
});
