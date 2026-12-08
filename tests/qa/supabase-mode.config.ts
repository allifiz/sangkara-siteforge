import { defineConfig } from "@playwright/test";
import shared from "../../playwright.config";

export default defineConfig({
  ...shared,
  testDir: "../e2e",
  testMatch: "quality.spec.ts",
  webServer: {
    command: "npm run start -- --hostname 127.0.0.1 --port 3100",
    cwd: "../..",
    url: "http://127.0.0.1:3100/api/v1/health",
    env: { SITEFORGE_LOCAL_DEMO: "true" },
  },
});
