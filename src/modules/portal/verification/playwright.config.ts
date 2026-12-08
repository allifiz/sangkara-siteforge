import path from "node:path";
import { defineConfig } from "@playwright/test";
import shared from "../../../../playwright.config";

export default defineConfig({
  ...shared,
  testDir: ".",
  webServer: {
    command: "npm run start -- --hostname 127.0.0.1 --port 3100",
    url: "http://127.0.0.1:3100/api/v1/health",
    env: { SITEFORGE_MODE: "mock" },
    cwd: path.resolve(__dirname, "../../../.."),
  },
});
