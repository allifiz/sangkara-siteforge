import { describe, expect, it } from "vitest";
import {
  localDashboardFixturesEnabled,
  localDemoEnabled,
  parseEnv,
} from "./env-schema";

const staging = {
  SITEFORGE_DEPLOYMENT: "staging",
  SITEFORGE_MODE: "supabase",
  SUPABASE_URL: "https://sandbox.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
  PORTAL_APP_ORIGIN: "https://staging.example.com",
};

describe("deployment safeguards", () => {
  it("keeps the loopback fixture modes available for CI and QA", () => {
    const input = {
      NODE_ENV: "production",
      SITEFORGE_MODE: "mock",
      SITEFORGE_LOCAL_DEMO: "true",
      SITEFORGE_DASHBOARD_FIXTURES: "sample",
    };
    expect(parseEnv(input)).toEqual({ mode: "mock" });
    expect(localDemoEnabled(input)).toBe(true);
    expect(localDashboardFixturesEnabled(input)).toBe(true);
    expect(localDemoEnabled({ ...input, SITEFORGE_MODE: "supabase" })).toBe(
      false,
    );
  });

  it.each([
    { VERCEL: "1" },
    { VERCEL_ENV: "preview" },
    { VERCEL_TARGET_ENV: "internal" },
    { SITEFORGE_REQUIRE_DEPLOYED: "true" },
  ])("requires an explicit deployed mode for %j", (marker) => {
    expect(() => parseEnv(marker)).toThrow("SITEFORGE_DEPLOYMENT");
    expect(() =>
      localDemoEnabled({
        ...marker,
        SITEFORGE_MODE: "mock",
        SITEFORGE_LOCAL_DEMO: "true",
      }),
    ).toThrow("SITEFORGE_DEPLOYMENT");
  });

  it.each([
    ["SITEFORGE_MODE", "mock"],
    ["SITEFORGE_LOCAL_DEMO", "true"],
    ["SITEFORGE_DASHBOARD_FIXTURES", "empty"],
    ["PORTAL_DECISIONS_ENABLED", "true"],
    ["PORTAL_PREVIEW_ACCESS_READY", "true"],
    ["SUPABASE_URL", "http://127.0.0.1:1"],
    ["PORTAL_APP_ORIGIN", "https://private-canary@example.com"],
  ])("rejects unsafe deployed %s without printing its value", (key, value) => {
    expect(() => parseEnv({ ...staging, [key]: value })).toThrow(
      new RegExp(`^Invalid SiteForge deployment: ${key}$`),
    );
  });

  it("accepts explicit staging and blocks fixture actors regardless of mode", () => {
    expect(parseEnv({ ...staging, VERCEL_ENV: "preview" }).mode).toBe(
      "supabase",
    );
    const unsafe = {
      ...staging,
      SITEFORGE_MODE: "mock",
      SITEFORGE_LOCAL_DEMO: "true",
      SITEFORGE_DASHBOARD_FIXTURES: "sample",
    };
    expect(localDemoEnabled(unsafe)).toBe(false);
    expect(localDashboardFixturesEnabled(unsafe)).toBe(false);
    expect(() => parseEnv({ ...staging, VERCEL_ENV: "production" })).toThrow(
      "production mode",
    );
  });
});
