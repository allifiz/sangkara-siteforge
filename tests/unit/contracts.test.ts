import { describe, expect, it } from "vitest";
import { createProject } from "../../src/contracts/domain";
import { enqueueJob } from "../../src/contracts/jobs";
import { parseEnv } from "../../src/server/env-schema";

describe("foundation contracts", () => {
  it("accepts both project entry paths", () => {
    expect(
      createProject.parse({
        name: " Studio ",
        input: { kind: "manual", description: "Business profile" },
      }).name,
    ).toBe("Studio");
    expect(
      createProject.safeParse({
        name: "Studio",
        input: { kind: "website", url: "https://example.com" },
      }).success,
    ).toBe(true);
  });
  it("rejects unsupported URL schemes", () => {
    expect(
      createProject.safeParse({
        name: "Studio",
        input: { kind: "website", url: "file:///tmp/example" },
      }).success,
    ).toBe(false);
  });
  it("rejects unversioned job payloads", () => {
    expect(
      enqueueJob.safeParse({
        projectId: "550e8400-e29b-41d4-a716-446655440000",
        idempotencyKey: "project:v1",
        payload: { kind: "analyze", sourceVersion: 1 },
      }).success,
    ).toBe(false);
  });
  it("defaults to mock and redacts invalid configuration values", () => {
    expect(parseEnv({})).toEqual({ mode: "mock" });
    expect(() =>
      parseEnv({
        SITEFORGE_MODE: "supabase",
        SUPABASE_PUBLISHABLE_KEY: "sensitive-value",
      }),
    ).toThrow(
      /^Invalid SiteForge environment: supabaseUrl, supabasePublishableKey$/,
    );
  });
});
