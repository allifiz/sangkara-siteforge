import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { analysis } from "../../contracts/analysis";
import type { ProjectSummary } from "../../contracts/domain";
import type { JobLease } from "../../contracts/jobs";
import { createSiteAnalyzer, enqueueAnalysis, runAnalysisJob } from "./index";
import { crawlLimits, type CrawlNetwork } from "./network";

const project: ProjectSummary = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "Source label",
  input: { kind: "website", url: "https://studio.example.com/" },
  sourceVersion: 2,
  createdAt: "2026-12-08T00:00:00Z",
};

const signal = () => new AbortController().signal;

function response(
  html = "",
  status = 200,
  headers: Record<string, string> = {
    "content-type": "text/html; charset=utf-8",
  },
) {
  return {
    status,
    headers,
    body: (async function* () {
      yield Buffer.from(html);
    })(),
    close: vi.fn(),
  };
}

function network(
  request: CrawlNetwork["request"],
  addresses = ["93.184.216.34"],
) {
  return { resolve: vi.fn(async () => addresses), request: vi.fn(request) };
}

describe("Analysis v1", () => {
  it("extracts ordered Indonesian content, evidence, findings and unrated asset rights", async () => {
    const html = readFileSync(
      new URL("./fixtures/studio.html", import.meta.url),
      "utf8",
    );
    const transport = network(async (url) =>
      response(
        url.pathname === "/"
          ? html
          : "<title>Tentang kami</title><h1>Tentang kami</h1><p>Studio di Bandung.</p>",
      ),
    );
    const analyzer = createSiteAnalyzer(transport);
    const result = await analyzer.analyze(project, { signal: signal() });
    expect(analysis.parse(result)).toEqual(result);
    expect(result.business).toEqual({
      name: "Sangkar & Kayu",
      industry: "Kerajinan",
      serviceArea: "Bandung",
      summary: "Kerajinan kayu untuk rumah dan usaha.",
      offerings: ["Furnitur pesanan"],
    });
    expect(result.sections.map(({ heading }) => heading)).toEqual([
      "Sangkar & Kayu",
      "Layanan",
      "Furnitur pesanan",
      "Hubungi kami",
      "Tentang kami",
    ]);
    expect(
      result.evidence.some(
        ({ source }) =>
          source.kind === "website" && source.url.endsWith("/tentang"),
      ),
    ).toBe(true);
    expect(
      result.seo.some(({ summary }) => summary.includes("Canonical")),
    ).toBe(true);
    expect(
      result.usability.some(({ summary }) => summary.includes("alt text")),
    ).toBe(true);
    expect(result.assets).toMatchObject([
      {
        origin: {
          kind: "website",
          url: "https://studio.example.com/img/work.jpg",
        },
        rightsStatus: "unknown",
      },
    ]);
    expect(result.sections[2].assetIds).toEqual([result.assets[0].id]);
    expect(
      transport.request.mock.calls.map(([url, address]) => [
        url.pathname,
        address,
      ]),
    ).toEqual([
      ["/", "93.184.216.34"],
      ["/tentang", "93.184.216.34"],
    ]);
    expect(await analyzer.analyze(project, { signal: signal() })).toEqual(
      result,
    );
  });

  it("analyzes manual fields without DNS and preserves unknowns", async () => {
    const transport = network(async () => response());
    const result = await createSiteAnalyzer(transport).analyze(
      {
        ...project,
        input: {
          kind: "manual",
          description:
            "Business name: Acme\nArea layanan: Bandung\nLayanan:\n- Konsultasi\n- Desain\n## Tentang kami\nStudio mandiri.",
        },
      },
      { signal: signal() },
    );
    expect(result.business).toMatchObject({
      name: "Acme",
      serviceArea: "Bandung",
      offerings: ["Konsultasi", "Desain"],
    });
    expect(result.unknowns).toContainEqual(
      expect.objectContaining({ field: "business.industry" }),
    );
    expect(
      result.evidence.every(({ source }) => source.kind === "manual"),
    ).toBe(true);
    expect(result.assets).toEqual([]);
    expect(transport.resolve).not.toHaveBeenCalled();
  });
});

describe("crawler network policy", () => {
  it.each([
    "127.0.0.1",
    "10.0.0.1",
    "169.254.169.254",
    "100.64.0.1",
    "::1",
    "fc00::1",
    "::ffff:127.0.0.1",
    "fe80::1",
    "2001:db8::1",
  ])("rejects a mixed DNS response containing %s", async (address) => {
    const transport = network(
      async () => response(),
      ["93.184.216.34", address],
    );
    await expect(
      createSiteAnalyzer(transport).analyze(project, { signal: signal() }),
    ).rejects.toMatchObject({ code: "DESTINATION_DENIED" });
    expect(transport.request).not.toHaveBeenCalled();
  });

  it.each([
    "file:///tmp/data",
    "https://user@studio.example.com/",
    "http://studio.example.com:8080/",
    "http://localhost/",
    "http://127.0.0.1/",
  ])("rejects disallowed source %s before transport", async (url) => {
    const transport = network(async () => response());
    await expect(
      createSiteAnalyzer(transport).analyze(
        { ...project, input: { kind: "website", url } },
        { signal: signal() },
      ),
    ).rejects.toMatchObject({ code: "DESTINATION_DENIED" });
    expect(transport.resolve).not.toHaveBeenCalled();
    expect(transport.request).not.toHaveBeenCalled();
  });

  it("resolves and validates redirect destinations before issuing a request", async () => {
    const redirect = response("", 302, { location: "https://other.site.com/" });
    const transport = network(async () => redirect);
    transport.resolve
      .mockResolvedValueOnce(["93.184.216.34"])
      .mockResolvedValueOnce(["192.168.0.1"]);
    await expect(
      createSiteAnalyzer(transport).analyze(project, { signal: signal() }),
    ).rejects.toMatchObject({ code: "DESTINATION_DENIED" });
    expect(transport.request).toHaveBeenCalledTimes(1);
    expect(redirect.close).toHaveBeenCalledOnce();
  });

  it("limits redirect hops, including repeated destinations", async () => {
    const transport = network(async () => response("", 302, { location: "/" }));
    await expect(
      createSiteAnalyzer(transport).analyze(project, { signal: signal() }),
    ).rejects.toMatchObject({ code: "CRAWL_LIMIT" });
    expect(transport.request).toHaveBeenCalledTimes(crawlLimits.redirects + 1);
  });

  it("enforces page count and does not follow links from secondary pages", async () => {
    const html = Array.from(
      { length: 8 },
      (_, index) => '<a href="/services/' + index + '">Services</a>',
    ).join("");
    const transport = network(async () => response(html));
    await createSiteAnalyzer(transport).analyze(project, { signal: signal() });
    expect(transport.request).toHaveBeenCalledTimes(crawlLimits.pages);
  });

  it("closes an oversized streamed body", async () => {
    const large = response("a".repeat(crawlLimits.bytes + 1));
    const transport = network(async () => large);
    await expect(
      createSiteAnalyzer(transport).analyze(project, { signal: signal() }),
    ).rejects.toMatchObject({ code: "CRAWL_LIMIT" });
    expect(large.close).toHaveBeenCalledOnce();
  });

  it("does not connect after abort during DNS lookup", async () => {
    const controller = new AbortController();
    const transport = network(async () => response());
    transport.resolve.mockImplementation(async () => {
      controller.abort();
      return ["93.184.216.34"];
    });
    await expect(
      createSiteAnalyzer(transport).analyze(project, {
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ code: "CRAWL_ABORTED" });
    expect(transport.request).not.toHaveBeenCalled();
  });
});

describe("analysis job adapter", () => {
  const lease: JobLease = {
    id: "00000000-0000-4000-8000-000000000002",
    request: {
      schemaVersion: 1,
      projectId: project.id,
      idempotencyKey: "request-1",
      payload: { kind: "analyze", sourceVersion: 2 },
    },
    token: "lease",
    expiresAt: "2026-12-08T00:00:30Z",
    attempt: 1,
  };

  it("passes a validated result to completion and propagates lease loss", async () => {
    const complete = vi.fn(async () => "lease_lost" as const);
    const fail = vi.fn();
    const deps = {
      loadProject: async () => project,
      analyzer: createSiteAnalyzer(
        network(async () => response("<h1>Business</h1>")),
      ),
      queue: { complete, fail },
    };
    expect(await runAnalysisJob(lease, deps, signal())).toBe("lease_lost");
    expect(complete).toHaveBeenCalledWith(
      lease,
      expect.objectContaining({
        kind: "analyze",
        analysis: expect.objectContaining({ schemaVersion: 1 }),
      }),
    );
    expect(fail).not.toHaveBeenCalled();
  });

  it("does not analyze another project or stale source", async () => {
    const analyze = vi.fn();
    const complete = vi.fn();
    const fail = vi.fn();
    for (const source of [
      { ...project, id: lease.id },
      { ...project, sourceVersion: 3 },
    ]) {
      expect(
        await runAnalysisJob(
          lease,
          {
            loadProject: async () => source,
            analyzer: { analyze },
            queue: { complete, fail },
          },
          signal(),
        ),
      ).toBe("failed");
    }
    expect(analyze).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
    expect(fail).toHaveBeenCalledWith(lease, {
      code: "SOURCE_UNAVAILABLE",
      retryable: false,
    });
  });
});

describe("analysis enqueue HTTP boundary", () => {
  const request = (origin = "https://app.example.com") =>
    new Request("https://app.example.com/api/v1/analysis/" + project.id, {
      method: "POST",
      headers: { origin, "Idempotency-Key": "request-1" },
    });

  it("enforces origin and verified session before reaching enqueue", async () => {
    const enqueueCurrentSource = vi.fn();
    const connect = vi.fn(async () => ({
      getUserId: async () => null,
      enqueueCurrentSource,
    }));
    expect(
      (
        await enqueueAnalysis(
          request("https://other.example.com"),
          project.id,
          connect,
        )
      ).status,
    ).toBe(403);
    expect(connect).not.toHaveBeenCalled();
    expect((await enqueueAnalysis(request(), project.id, connect)).status).toBe(
      401,
    );
    expect(enqueueCurrentSource).not.toHaveBeenCalled();
  });

  it("returns generic project denial, conflict, and accepted job results", async () => {
    const enqueueCurrentSource = vi
      .fn()
      .mockResolvedValueOnce({ kind: "missing" })
      .mockResolvedValueOnce({ kind: "conflict" })
      .mockResolvedValueOnce({ kind: "queued", jobId: project.id });
    const connect = async () => ({
      getUserId: async () => "actor",
      enqueueCurrentSource,
    });
    expect((await enqueueAnalysis(request(), project.id, connect)).status).toBe(
      404,
    );
    expect((await enqueueAnalysis(request(), project.id, connect)).status).toBe(
      409,
    );
    const queued = await enqueueAnalysis(request(), project.id, connect);
    expect(queued.status).toBe(202);
    expect(await queued.json()).toEqual({ data: { jobId: project.id } });
    expect(enqueueCurrentSource).toHaveBeenCalledWith(project.id, "request-1");
  });
});
