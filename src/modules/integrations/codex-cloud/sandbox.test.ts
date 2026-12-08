import { designSpecification } from "../../../contracts/design";
import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { ProviderHttp } from "../http";
import { readSandboxAssignment, requireSandboxStaging } from "./sandbox-config";
import { sandboxContextWriter } from "./sandbox-context";
import { inspectSandboxFiles } from "./sandbox-validator";

const projectId = "11111111-1111-4111-8111-111111111111";
const taskId = "22222222-2222-4222-8222-222222222222";
const attemptId = "33333333-3333-4333-8333-333333333333";

describe("live sandbox boundaries", () => {
  it("requires staging and prevents mapping to the application repository", () => {
    const env = {
      SITEFORGE_DEPLOYMENT: "staging",
      SITEFORGE_MODE: "supabase",
      SUPABASE_URL: "https://sandbox.example.org",
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fake",
      PORTAL_APP_ORIGIN: "https://staging.example.org",
      SITEFORGE_CODEX_SANDBOX_PROJECT_ID: projectId,
      SITEFORGE_CODEX_SANDBOX_REPOSITORY: "studio/private-sandbox",
      SITEFORGE_CODEX_SANDBOX_BASE_COMMIT: "a".repeat(40),
      SITEFORGE_CODEX_SANDBOX_SOURCE_ROOT: "website",
    };
    expect(readSandboxAssignment(env).projectId).toBe(projectId);
    expect(requireSandboxStaging(env).mode).toBe("supabase");
    expect(() =>
      requireSandboxStaging({ ...env, SITEFORGE_DEPLOYMENT: "production" }),
    ).toThrow();
    expect(() =>
      requireSandboxStaging({ ...env, PORTAL_PREVIEW_ACCESS_READY: "true" }),
    ).toThrow();
    expect(() =>
      readSandboxAssignment({
        ...env,
        SITEFORGE_CODEX_SANDBOX_REPOSITORY: "Allifiz/Sangkara-SiteForge",
      }),
    ).toThrow();
  });

  it("reuses a verified private context ref containing exactly the approved manifest", async () => {
    const viewport = { columns: 1, gapRem: 1, navigation: "expanded" };
    const font = { family: "system-sans", weight: 400, sizeRem: 1 };
    const manifest = {
      schemaVersion: 1 as const,
      approvedContentId: projectId,
      title: "Approved fixture",
      business: { name: "Fixture", offerings: [] },
      sections: [],
      assets: [],
      specification: designSpecification.parse({
        schemaVersion: 1,
        artDirection: "Fixture",
        composition: {
          hero: "centered",
          contentMaxWidthPx: 800,
          sectionGapRem: 1,
        },
        typography: { heading: font, body: font },
        palette: {
          background: "#ffffff",
          surface: "#ffffff",
          text: "#111111",
          accent: "#eeeeee",
          onAccent: "#111111",
        },
        ornaments: [],
        sections: [{ sectionId: projectId, layout: "stack" }],
        responsive: { mobile: viewport, tablet: viewport, desktop: viewport },
      }),
    };
    const bytes = Buffer.from(JSON.stringify(manifest));
    const blob = createHash("sha1")
      .update(`blob ${bytes.length}\0`)
      .update(bytes)
      .digest("hex");
    const ref = `siteforge/context/${taskId}/${attemptId}`;
    const base = "a".repeat(40);
    const commit = "b".repeat(40);
    const tree = "c".repeat(40);
    const replies = [
      { private: true, full_name: "studio/private-sandbox" },
      { ref: `refs/heads/${ref}`, object: { sha: commit, type: "commit" } },
      { sha: commit, tree: { sha: tree }, parents: [{ sha: base }] },
      {
        sha: tree,
        truncated: false,
        tree: [
          {
            type: "blob",
            mode: "100644",
            path: "siteforge-context/manifest.json",
            sha: blob,
          },
        ],
      },
    ];
    const fetch = vi.fn(async () => Response.json(replies.shift()));
    const write = sandboxContextWriter(
      new ProviderHttp("fixture", fetch),
      "studio/private-sandbox",
      base,
    );
    const input = {
      prefix: `generation/${projectId}/${taskId}/${attemptId}`,
      manifest,
      assets: [],
    };
    expect(await write(input, new AbortController().signal)).toBe(
      `${ref}/${commit}`,
    );
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it("accepts constrained static HTML and rejects executable content and remote CSS", () => {
    const head =
      '<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="site.css"></head>';
    const make = (markup: string, css: string) =>
      new Map([
        [
          "index.html",
          { bytes: Buffer.from(head + markup + "</html>"), type: "text/html" },
        ],
        ["site.css", { bytes: Buffer.from(css), type: "text/css" }],
      ]);
    expect(() =>
      inspectSandboxFiles(
        make("<body><h1>Approved</h1></body>", "h1{color:green}"),
        new Map(),
      ),
    ).not.toThrow();
    expect(() =>
      inspectSandboxFiles(
        make("<body><script>alert(1)</script></body>", ""),
        new Map(),
      ),
    ).toThrow();
    expect(() =>
      inspectSandboxFiles(
        make(
          "<body><h1>Approved</h1></body>",
          "body{background:url(https://example.org/a)}",
        ),
        new Map(),
      ),
    ).toThrow();
    expect(() =>
      inspectSandboxFiles(
        make('<body><h1 onclick="alert(1)">Approved</h1></body>', ""),
        new Map(),
      ),
    ).toThrow();
  });
});

it.skipIf(!process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE)(
  "validates the exact Git blob in sandboxed Chromium and writes only a private bundle",
  async () => {
    const { mkdtemp, readFile, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { sandboxValidator } = await import("./sandbox-validator");
    const { branchForGeneration } =
      await import("../../../contracts/generation");
    const directory = await mkdtemp(
      join(tmpdir(), "siteforge-sandbox-validation-"),
    );
    const baseCommit = "a".repeat(40);
    const commit = "b".repeat(40);
    const tree = "c".repeat(40);
    const repository = "studio/private-sandbox";
    const name = branchForGeneration(taskId, attemptId);
    const date = new Date().toISOString();
    const html = Buffer.from(
      '<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Fixture</title></head><body><main><h1>Approved fixture</h1></main></body></html>',
    );
    const sha = createHash("sha1")
      .update(`blob ${html.length}\0`)
      .update(html)
      .digest("hex");
    const fetch = vi.fn(async (url: string | URL | Request) => {
      const answers: Record<string, unknown> = {
        [`/repos/${repository}/git/commits/${commit}`]: {
          sha: commit,
          tree: { sha: tree },
        },
        [`/repos/${repository}/git/trees/${tree}`]: {
          sha: tree,
          truncated: false,
          tree: [
            {
              path: "website/index.html",
              mode: "100644",
              type: "blob",
              sha,
              size: html.length,
            },
          ],
        },
        [`/repos/${repository}/git/blobs/${sha}`]: {
          sha,
          encoding: "base64",
          content: html.toString("base64"),
        },
      };
      return Response.json(answers[new URL(String(url)).pathname]);
    });
    try {
      const validator = sandboxValidator(
        new ProviderHttp("fixture", fetch),
        repository,
        "website",
        directory,
        process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE!,
      );
      const artifact = await validator.validate({
        attempt: {
          id: attemptId,
          taskId,
          number: 1,
          state: "validating",
          repository,
          branch: name,
          baseCommit,
          createdAt: date,
        },
        projectId,
        source: { repository, name, baseCommit, commit, verifiedAt: date },
        artifactPrefix: "test-output",
        approvedAssets: [],
        signal: AbortSignal.timeout(20_000),
      });
      expect(artifact.validation).toMatchObject({
        security: "passed",
        build: "passed",
        responsive: "passed",
      });
      expect(artifact.sha256).toBe(
        createHash("sha256")
          .update(
            await readFile(join(directory, "test-output", "artifact.json")),
          )
          .digest("hex"),
      );
      expect(fetch).toHaveBeenCalledTimes(3);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  },
  25_000,
);
