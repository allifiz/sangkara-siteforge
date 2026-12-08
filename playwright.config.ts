import { defineConfig, devices } from "@playwright/test";

const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
const demo = process.env.SITEFORGE_LOCAL_DEMO === "true";
const port = demo ? 3102 : 3100;
const url = `http://127.0.0.1:${port}`;
export default defineConfig({
  testDir: "./tests/e2e",
  use: { baseURL: url, trace: "retain-on-failure" },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        headless: true,
        launchOptions: { executablePath },
      },
    },
  ],
  webServer: {
    command: demo
      ? "npm run demo"
      : "npm run start -- --hostname 127.0.0.1 --port 3100",
    url: `${url}/api/v1/health`,
  },
});
