import { defineConfig } from "@playwright/test";

const demo = process.env.SITEFORGE_LOCAL_DEMO === "true";
const port = demo ? 3103 : 3101;
const url = `http://127.0.0.1:${port}`;
export default defineConfig({
  testMatch: demo ? "generation.spec.ts" : "workspace.spec.ts",
  use: {
    baseURL: url,
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    },
  },
  webServer: {
    command: `npm run start -- --hostname 127.0.0.1 --port ${port}`,
    cwd: "../../..",
    env: demo
      ? {
          SITEFORGE_MODE: "mock",
          SITEFORGE_LOCAL_DEMO: "true",
          SITEFORGE_GENERATION_FIXTURE_FAIL_FIRST: "true",
        }
      : { SITEFORGE_MODE: "mock", SITEFORGE_DASHBOARD_FIXTURES: "sample" },
    url: `${url}/api/v1/health`,
  },
});
