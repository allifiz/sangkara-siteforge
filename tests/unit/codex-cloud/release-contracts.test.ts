import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import {
  branchForGeneration,
  deploymentResult,
  generatedArtifact,
  repositoryBranch,
} from "../../../src/contracts/generation";
import {
  localDashboardFixturesEnabled,
  localDemoEnabled,
  parseEnv,
} from "../../../src/server/env-schema";

const id = "12345678-1111-4111-8111-111111111111";
const attemptId = "12345678-2222-4222-8222-222222222222";
const now = "2026-12-08T00:00:00Z";
const bytes = Buffer.from("<!doctype html><title>Fixture</title>");
const sha256 = (input: Buffer) =>
  createHash("sha256").update(input).digest("hex");
const source = {
  repository: "fixture/studio",
  name: branchForGeneration(id, attemptId),
  baseCommit: "a".repeat(40),
  commit: "b".repeat(40),
  verifiedAt: now,
};
const artifact = {
  id,
  attemptId,
  projectId: id,
  source,
  sha256: sha256(bytes),
  validation: {
    runId: id,
    policyVersion: "fixture-v1",
    checkedAt: now,
    security: "passed",
    build: "passed",
    responsive: "passed",
  },
};

// Fixture oracle. The independent GitHub verifier and validator are pending.
function fixtureRelease(
  candidate: unknown,
  storedBytes = bytes,
  authorized = true,
) {
  const parsed = generatedArtifact.safeParse(candidate);
  if (!parsed.success || !authorized) return "withheld";
  const evidence = parsed.data;
  const checks = evidence.validation;
  return evidence.attemptId === attemptId &&
    evidence.projectId === id &&
    evidence.source.repository === source.repository &&
    evidence.source.name === source.name &&
    evidence.source.baseCommit === source.baseCommit &&
    evidence.source.commit === source.commit &&
    evidence.sha256 === sha256(storedBytes) &&
    checks.policyVersion === "fixture-v1" &&
    Date.parse(checks.checkedAt) >= Date.parse(source.verifiedAt) &&
    checks.build === "passed" &&
    checks.security === "passed" &&
    checks.responsive === "passed"
    ? "eligible"
    : "withheld";
}

it("requires matching independent evidence and checks artifact bytes plus authorization", () => {
  expect(fixtureRelease(artifact)).toBe("eligible");
  expect(fixtureRelease(artifact, Buffer.from("other bytes"))).toBe("withheld");
  expect(fixtureRelease(artifact, bytes, false)).toBe("withheld");
  expect(fixtureRelease({ ...artifact, attemptId: id })).toBe("withheld");
  expect(fixtureRelease({ ...artifact, projectId: attemptId })).toBe(
    "withheld",
  );
  expect(fixtureRelease({ ...artifact, validation: undefined })).toBe(
    "withheld",
  );
  expect(
    fixtureRelease({
      ...artifact,
      validation: { ...artifact.validation, checkedAt: "2026-12-07T00:00:00Z" },
    }),
  ).toBe("withheld");
});

it.each([
  { repository: "fixture/other" },
  { name: branchForGeneration(attemptId, id) },
  { baseCommit: "c".repeat(40) },
  { commit: "d".repeat(40) },
])(
  "withholds structurally valid evidence when the trusted repository assignment differs %j",
  (different) => {
    const claimed = { ...source, ...different };
    expect(repositoryBranch.safeParse(claimed).success).toBe(true);
    expect(fixtureRelease({ ...artifact, source: claimed })).toBe("withheld");
  },
);

it.each(["security", "build", "responsive"] as const)(
  "withholds failed %s validation",
  (check) => {
    const validation = { ...artifact.validation, [check]: "failed" };
    expect(fixtureRelease({ ...artifact, validation })).toBe("withheld");
  },
);

it("projects a protected release without a direct storage URL", () => {
  const fixture = {
    state: "protected",
    artifactId: id,
    releaseId: attemptId,
    deploymentId: "fixture",
    url: "https://private.example.test/sample",
  };
  expect(deploymentResult.parse(fixture)).toEqual({
    state: "protected",
    artifactId: id,
    releaseId: attemptId,
    deploymentId: "fixture",
  });
});

it.each(["staging", "production"])(
  "rejects demo and early release settings in %s",
  (deployment) => {
    const env = {
      SITEFORGE_DEPLOYMENT: deployment,
      SITEFORGE_REQUIRE_DEPLOYED: "true",
      SITEFORGE_MODE: "supabase",
      SUPABASE_URL: "https://db.example.test",
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fixture",
      PORTAL_APP_ORIGIN: "https://app.example.test",
    };
    expect(parseEnv(env).mode).toBe("supabase");
    const unsafe = {
      ...env,
      SITEFORGE_LOCAL_DEMO: "true",
      SITEFORGE_DASHBOARD_FIXTURES: "sample",
      PORTAL_DECISIONS_ENABLED: "true",
      PORTAL_PREVIEW_ACCESS_READY: "true",
    };
    expect(localDemoEnabled({ ...unsafe, SITEFORGE_MODE: "mock" })).toBe(false);
    expect(
      localDashboardFixturesEnabled({ ...unsafe, SITEFORGE_MODE: "mock" }),
    ).toBe(false);
    expect(() => parseEnv(unsafe)).toThrow(
      "Invalid SiteForge deployment: SITEFORGE_LOCAL_DEMO, SITEFORGE_DASHBOARD_FIXTURES, PORTAL_DECISIONS_ENABLED, PORTAL_PREVIEW_ACCESS_READY",
    );
  },
);

it.each([
  ["task", "-".repeat(36), attemptId],
  ["attempt", id, "-".repeat(36)],
  ["attempt version", id, "22222222-2222-0222-8222-222222222222"],
  ["task variant", "11111111-1111-4111-1111-111111111111", attemptId],
  ["uppercase", "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA", attemptId],
])(
  "CCQA-03 rejects a noncanonical %s UUID in a verified branch name",
  (_, task, attempt) => {
    expect(repositoryBranch.safeParse(source).success).toBe(true);
    expect(
      repositoryBranch.safeParse({
        ...source,
        name: `siteforge/generation/${task}/${attempt}`,
      }).success,
    ).toBe(false);
  },
);
