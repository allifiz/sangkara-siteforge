import { defineConfig } from "@playwright/test";

export default defineConfig({
  testMatch: ["fixture-previews.spec.ts", "codex-static.spec.ts"],
  outputDir: "../../test-results/fixture-previews",
  preserveOutput: "always",
  use: {
    browserName: "chromium",
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    },
  },
});
