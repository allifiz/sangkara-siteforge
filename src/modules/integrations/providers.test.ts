import { describe, expect, it, vi } from "vitest";
import { GitHubPreviewArchive } from "./github";
import { ProviderHttp } from "./http";
import { MockPreviewPublisher, StaticPreviewPublisher } from "./publisher";
import { LeadFlow, NineRouter } from "./read-providers";
import { digest, publicationOperation } from "./static-artifact";
import { VercelPreviewDeployment } from "./vercel";

const signal = new AbortController().signal;
const files = [
  {
    path: "index.html",
    base64: Buffer.from("<h1>Preview</h1>").toString("base64"),
  },
];
const body = Buffer.from(JSON.stringify({ files }));
const artifact = {
  projectId: "10000000-0000-4000-8000-000000000001",
  conceptId: "10000000-0000-4000-8000-000000000002",
  approvedContentId: "10000000-0000-4000-8000-000000000003",
  artifactKey: "artifacts/preview.json",
  sha256: digest(body),
};
const operation = publicationOperation(artifact);
const options = { idempotencyKey: "caller-key", signal };
const modelInput = {
  system: "Return an object",
  untrustedContext: "Website copy",
  signal,
};

describe("read providers", () => {
  it("sends distinct instructions and untrusted content and validates JSON", async () => {
    const transport = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          choices: [
            { finish_reason: "stop", message: { content: '{"answer":42}' } },
          ],
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          choices: [{ finish_reason: "stop", message: { content: "[]" } }],
        }),
      );
    const provider = new NineRouter(
      "https://router.example/v1",
      "fixture",
      new ProviderHttp("fixture-key", transport),
    );
    await expect(provider.complete(modelInput)).resolves.toEqual({
      answer: 42,
    });
    expect(
      JSON.parse(String(transport.mock.calls[0][1]?.body)).messages,
    ).toEqual([
      { role: "system", content: modelInput.system },
      { role: "user", content: modelInput.untrustedContext },
    ]);
    await expect(provider.complete(modelInput)).rejects.toMatchObject({
      code: "INVALID_PROVIDER_RESPONSE",
    });
  });

  it("bounds provider timeouts and keeps timeout details private", async () => {
    const transport = vi.fn<typeof fetch>(
      async (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(new Error("private upstream details")),
          );
        }),
    );
    const provider = new NineRouter(
      "https://router.example/v1",
      "fixture",
      new ProviderHttp("fixture-key", transport, 5),
    );
    await expect(provider.complete(modelInput)).rejects.toMatchObject({
      message: "PROVIDER_TIMEOUT",
      retryable: true,
    });
  });

  it("maps missing leads and rejects invalid websites", async () => {
    const transport = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(
        Response.json({ name: "Lead", website: "file:///host" }),
      );
    const provider = new LeadFlow(
      "https://leads.example/v1",
      new ProviderHttp("fixture-key", transport),
    );
    await expect(provider.get("missing", signal)).resolves.toBeNull();
    await expect(provider.get("invalid", signal)).rejects.toMatchObject({
      code: "INVALID_PROVIDER_RESPONSE",
    });
  });
});

describe("static publishing", () => {
  it("returns the same mock deployment for the same immutable artifact", async () => {
    const publisher = new MockPreviewPublisher();
    await expect(publisher.publish(artifact, options)).resolves.toEqual(
      await publisher.publish(artifact, {
        ...options,
        idempotencyKey: "different",
      }),
    );
  });

  it("rejects incorrect digests before writing anywhere", async () => {
    const archive = { archive: vi.fn() };
    const deployment = { deploy: vi.fn() };
    const publisher = new StaticPreviewPublisher(
      async () => Buffer.from("incorrect"),
      archive,
      deployment,
    );
    await expect(publisher.publish(artifact, options)).rejects.toMatchObject({
      code: "INVALID_ARTIFACT",
    });
    expect(archive.archive).not.toHaveBeenCalled();
    expect(deployment.deploy).not.toHaveBeenCalled();
  });

  it("reconciles a GitHub ref created before a lost response", async () => {
    const { createHash } = await import("node:crypto");
    const contents = Buffer.from(files[0].base64, "base64");
    const expected = createHash("sha1")
      .update(`blob ${contents.length}\0`)
      .update(contents)
      .digest("hex");
    const commit = "c".repeat(40);
    const tree = "a".repeat(40);
    const transport = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ private: true }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ sha: expected }))
      .mockResolvedValueOnce(Response.json({ sha: tree }))
      .mockResolvedValueOnce(Response.json({ sha: commit }))
      .mockRejectedValueOnce(new Error("connection closed"))
      .mockResolvedValueOnce(Response.json({ object: { sha: commit } }))
      .mockResolvedValueOnce(Response.json({ tree: { sha: tree } }))
      .mockResolvedValueOnce(
        Response.json({
          truncated: false,
          tree: [
            { path: "index.html", mode: "100644", type: "blob", sha: expected },
          ],
        }),
      );
    const archive = new GitHubPreviewArchive(
      "org/archive",
      new ProviderHttp("fixture", transport),
    );
    await expect(
      archive.archive(operation, files, signal),
    ).resolves.toBeUndefined();
    expect(
      transport.mock.calls.filter(([url]) => String(url).endsWith("/git/refs")),
    ).toHaveLength(1);
  });

  it("reconciles an uncertain Vercel create without repeating it", async () => {
    const config = { projectId: "prj_test", projectName: "previews" };
    const created = {
      uid: "dpl_test",
      url: "fixture.vercel.app",
      readyState: "READY",
      projectId: config.projectId,
      meta: { siteforgeOperation: operation },
    };
    const transport = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ deployments: [] }))
      .mockResolvedValueOnce(
        Response.json({ id: config.projectId, name: config.projectName }),
      )
      .mockRejectedValueOnce(new Error("connection closed"))
      .mockResolvedValueOnce(Response.json({ deployments: [] }))
      .mockResolvedValueOnce(Response.json({ deployments: [] }))
      .mockResolvedValueOnce(
        Response.json({ id: config.projectId, name: config.projectName }),
      )
      .mockResolvedValueOnce(Response.json({ deployments: [created] }));
    const reservations = {
      reserveDeployment: vi
        .fn()
        .mockResolvedValueOnce(true)
        .mockResolvedValue(false),
    };
    const deployment = new VercelPreviewDeployment(
      config,
      new ProviderHttp("fixture", transport),
      reservations,
    );

    await expect(
      deployment.deploy(operation, files, signal),
    ).rejects.toMatchObject({ code: "DEPLOYMENT_PENDING", retryable: true });
    await expect(
      deployment.deploy(operation, files, signal),
    ).rejects.toMatchObject({ code: "DEPLOYMENT_PENDING" });
    await expect(deployment.deploy(operation, files, signal)).resolves.toEqual({
      deploymentId: created.uid,
      url: "https://fixture.vercel.app",
    });
    expect(
      transport.mock.calls.filter(([, init]) => init?.method === "POST"),
    ).toHaveLength(1);
  });

  it("reuses the artifact operation across a retry after archival", async () => {
    const archive = { archive: vi.fn().mockResolvedValue(undefined) };
    const result = { deploymentId: "test", url: "https://fixture.vercel.app" };
    const deployment = {
      deploy: vi
        .fn()
        .mockRejectedValueOnce(new Error("unavailable"))
        .mockResolvedValueOnce(result),
    };
    const publisher = new StaticPreviewPublisher(
      async () => body,
      archive,
      deployment,
    );
    await expect(publisher.publish(artifact, options)).rejects.toThrow(
      "unavailable",
    );
    await expect(
      publisher.publish(artifact, { ...options, idempotencyKey: "other" }),
    ).resolves.toEqual(result);
    expect(archive.archive.mock.calls.map(([key]) => key)).toEqual([
      operation,
      operation,
    ]);
    expect(deployment.deploy.mock.calls.map(([key]) => key)).toEqual([
      operation,
      operation,
    ]);
  });
});
