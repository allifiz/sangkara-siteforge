import { defineConfig } from "@playwright/test";

const url = "http://127.0.0.1:3101";
export default defineConfig({
  testMatch: "workspace.spec.ts",
  use: {
    baseURL: url,
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    },
  },
  webServer: {
    command: "npm run start -- --hostname 127.0.0.1 --port 3101",
    cwd: "../../..",
    env: { SITEFORGE_MODE: "mock", SITEFORGE_DASHBOARD_FIXTURES: "sample" },
    url: `${url}/api/v1/health`,
  },
});
