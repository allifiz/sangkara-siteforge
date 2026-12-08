import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { describe, expect, it, vi } from "vitest";
import type { PreviewRendererInput } from "../../contracts/preview";
import { createDesignPost } from "./enqueue";
import { fixtureId, makeFixture, samples, type DemoIndustry } from "./fixtures";
import {
  createConceptGenerator,
  createDesignJobHandler,
  createPreviewRenderer,
  deterministicModel,
} from "./index";

const signal = new AbortController().signal;
const industries = Object.keys(samples) as DemoIndustry[];
const generator = createConceptGenerator(deterministicModel);

async function renderFixture(industry: DemoIndustry) {
  const fixture = await makeFixture(industry);
  const concepts = await generator.generate(
    fixture.analysis,
    fixture.project,
    signal,
  );
  const inputs = concepts.map((concept) => ({
    projectId: concept.projectId,
    conceptId: concept.id,
    approvedContentId: fixture.approvedContentId,
    approvedContent: fixture.approvedContent,
    specification: concept.specification,
  }));
  const pages = new Map<string, string>();
  const storage = {
    readAsset: vi.fn(async (projectId: string, key: string) =>
      projectId === fixture.project.id &&
      key === fixture.approvedContent.assets[0].storageKey
        ? fixture.image
        : null,
    ),
    writeArtifact: vi.fn(async (key: string, data: Uint8Array) => {
      pages.set(key, Buffer.from(data).toString("utf8"));
    }),
  };
  const renderer = createPreviewRenderer(storage);
  return { fixture, concepts, inputs, renderer, storage, pages };
}

describe("concept generation", () => {
  it.each(industries)(
    "generates three stable directions for %s",
    async (industry) => {
      const { fixture, concepts } = await renderFixture(industry);
      expect(
        await generator.generate(fixture.analysis, fixture.project, signal),
      ).toEqual(concepts);
      expect(concepts.map((c) => c.specification.composition.hero)).toEqual([
        "centered",
        "split",
        "full-bleed",
      ]);
      expect(
        new Set(concepts.map((c) => c.specification.typography.heading.weight))
          .size,
      ).toBe(3);
      expect(
        new Set(
          concepts.map((c) =>
            c.specification.sections
              .map((section) => section.sectionId)
              .join(","),
          ),
        ).size,
      ).toBe(3);
    },
  );

  it("rejects unstructured output and valid UUIDs outside the analysis", async () => {
    const { fixture } = await renderFixture("hospitality");
    for (const output of [
      { message: "unstructured" },
      {
        editorial: [fixtureId(999)],
        studio: [fixtureId(998)],
        immersive: [fixtureId(997)],
      },
    ]) {
      const candidate = createConceptGenerator({
        complete: async () => output,
      });
      await expect(
        candidate.generate(fixture.analysis, fixture.project, signal),
      ).rejects.toThrow(/Invalid concept/);
    }
  });
});

describe("preview renderer", () => {
  it("renders only referenced approved copy and authorized images with a stable digest", async () => {
    const { inputs, renderer, pages, storage, fixture } =
      await renderFixture("travel");
    const input = inputs[0];
    input.approvedContent.sections[0].heading =
      '</h1><script>alert("test")</script>';
    input.approvedContent.assets[0].alt = '" onerror="bad"';
    input.specification.artDirection = "Internal model notes";
    const artifact = await renderer.render(input, signal);
    expect(await renderer.render(input, signal)).toEqual(artifact);
    const html = pages.get(artifact.artifactKey)!;
    expect(createHash("sha256").update(html).digest("hex")).toBe(
      artifact.sha256,
    );
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain('alt="&quot; onerror=&quot;bad&quot;"');
    expect(html).toContain("data:image/png;base64,");
    expect(html).not.toMatch(/<script|Internal model notes|https?:\/\//);
    expect(storage.readAsset).toHaveBeenCalledWith(
      fixture.project.id,
      "fixtures/travel.png",
      signal,
    );
    expect(storage.readAsset).toHaveBeenCalledTimes(2);
  });

  it("fails before writing on broken section, missing asset, unsupported MIME, or mismatched digest", async () => {
    const { inputs, renderer, storage } = await renderFixture("education");
    const mutations: ((input: PreviewRendererInput) => void)[] = [
      (input) => {
        input.specification.sections[0].sectionId = fixtureId(999);
      },
      (input) => {
        input.approvedContent.assets = [];
      },
      (input) => {
        Object.assign(input.approvedContent.assets[0], {
          mediaType: "image/svg+xml",
        });
      },
      (input) => {
        input.approvedContent.assets[0].sha256 = "0".repeat(64);
      },
    ];
    for (const mutate of mutations) {
      const input = structuredClone(inputs[0]);
      mutate(input);
      await expect(renderer.render(input, signal)).rejects.toThrow();
    }
    for (const asset of [
      null,
      Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"),
    ]) {
      const input = structuredClone(inputs[0]);
      storage.readAsset.mockImplementationOnce(async () => asset);
      if (asset)
        input.approvedContent.assets[0].sha256 = createHash("sha256")
          .update(asset)
          .digest("hex");
      await expect(renderer.render(input, signal)).rejects.toThrow(
        /preview asset/,
      );
    }
    expect(storage.writeArtifact).not.toHaveBeenCalled();
  });

  it("builds all 18 deterministic HTML previews", async () => {
    const output = process.env.SITEFORGE_DESIGN_DEMO_DIR;
    if (output) await mkdir(output, { recursive: true });
    const rows = [];
    for (const industry of industries) {
      const { inputs, renderer, pages, concepts } =
        await renderFixture(industry);
      const links = [];
      for (const [index, input] of inputs.entries()) {
        const artifact = await renderer.render(input, signal);
        const file = `${industry}-${input.specification.composition.hero}.html`;
        const html = pages.get(artifact.artifactKey)!;
        expect(html).toContain("<main>");
        if (output) await writeFile(join(output, file), html);
        links.push(`<li><a href="${file}">${concepts[index].name}</a></li>`);
      }
      expect(pages.size).toBe(3);
      rows.push(
        `<section><h2>${industry}</h2><ul>${links.join("")}</ul></section>`,
      );
    }
    if (output)
      await writeFile(
        join(output, "index.html"),
        `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>SiteForge design concepts</title><style>body{font:1.125rem/1.5 system-ui;margin:3rem auto;padding:0 1.5rem;max-width:65rem;background:#f4f1e9;color:#202a26}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr));gap:1rem}section{background:#fff;padding:0 1rem}h2{text-transform:capitalize}a{color:#23584b}</style><h1>SiteForge design concepts</h1><main>${rows.join("")}</main></html>`,
      );
  });

  it.skipIf(!process.env.SITEFORGE_DESIGN_BROWSER).each(industries)(
    "renders distinct desktop, tablet and narrow Chromium layouts for %s",
    async (industry) => {
      const { inputs, renderer, pages } = await renderFixture(industry);
      const browser = await chromium.launch({
        executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
      });
      try {
        const page = await browser.newPage();
        const structures = [];
        for (const input of inputs) {
          const artifact = await renderer.render(input, signal);
          const url = `https://preview.test/${input.conceptId}`;
          await page.route(url, (route) =>
            route.fulfill({
              contentType: "text/html; charset=utf-8",
              body: pages.get(artifact.artifactKey)!,
            }),
          );
          await page.goto(url);
          for (const width of [320, 768, 1440]) {
            await page.setViewportSize({ width, height: 900 });
            expect(
              await page.evaluate(() => document.documentElement.scrollWidth),
            ).toBe(width);
            expect(await page.locator("h1").count()).toBe(1);
            expect(
              await page
                .locator(".cover img")
                .evaluate(
                  (img: HTMLImageElement) =>
                    img.complete && img.naturalWidth > 0,
                ),
            ).toBe(true);
            expect(await page.locator("nav .collapsed").isVisible()).toBe(
              width === 320 ||
                (width === 768 &&
                  input.specification.composition.hero === "full-bleed"),
            );
            if (width === 320) {
              await page.locator("nav summary").press("Enter");
              expect(
                await page.locator("nav details a").first().isVisible(),
              ).toBe(true);
              const target = await page
                .locator("nav details a")
                .first()
                .getAttribute("href");
              await page.locator("nav details a").first().click();
              expect(new URL(page.url()).hash).toBe(target);
              await page.locator("nav summary").press("Enter");
            }
          }
          const media = (await page.locator(".cover-media").boundingBox())!;
          const copy = (await page.locator(".cover-copy").boundingBox())!;
          const font = await page
            .locator("h1")
            .evaluate((el) => getComputedStyle(el).fontFamily);
          structures.push({
            y: media.y - copy.y,
            x: media.x - copy.x,
            font,
            width: media.width,
          });
        }
        expect(structures[0].y).toBeGreaterThan(0);
        expect(structures[1].x).toBeGreaterThan(0);
        expect(structures[1].font).not.toEqual(structures[0].font);
        expect(structures[2].y).toBeLessThan(0);
        expect(structures[2].width).toBe(1440);
      } finally {
        await browser.close();
      }
    },
    20_000,
  );
});

describe("design jobs", () => {
  const job = (projectId: string) => ({
    projectId,
    idempotencyKey: "demo",
    schemaVersion: 1 as const,
  });

  it("runs scoped generation and preview requests and rejects mismatched data", async () => {
    const { fixture, renderer, inputs } = await renderFixture("wedding");
    const handler = createDesignJobHandler({
      generator,
      renderer,
      async loadAnalysis() {
        return fixture;
      },
      async loadPreviewInput() {
        return inputs[0];
      },
    });
    const request = job(fixture.project.id);
    const generation = {
      ...request,
      payload: {
        kind: "generate_concepts" as const,
        analysisId: fixture.analysis.id,
      },
    };
    expect(await handler(generation, signal)).toMatchObject({
      kind: "generate_concepts",
      concepts: Array(3).fill(expect.any(Object)),
    });
    const render = {
      ...request,
      payload: {
        kind: "render_preview" as const,
        conceptId: inputs[0].conceptId,
        approvedContentId: inputs[0].approvedContentId,
      },
    };
    expect(await handler(render, signal)).toMatchObject({
      kind: "render_preview",
      artifact: { projectId: fixture.project.id },
    });
    await expect(
      handler({ ...generation, projectId: fixtureId(999) }, signal),
    ).rejects.toThrow("Design analysis unavailable");
    await expect(
      handler({ ...render, projectId: fixtureId(999) }, signal),
    ).rejects.toThrow("Preview input unavailable");
  });

  it("checks origin, session, request shape and queue outcomes", async () => {
    const getUserId = vi.fn(async (): Promise<string | null> => fixtureId(1));
    const enqueue = vi.fn<CreateEnqueue>(async () => ({
      status: "queued",
      jobId: fixtureId(7),
    }));
    const handler = createDesignPost({ getUserId, enqueue });
    const url = "https://example.test/api/v1/design/1";
    const send = (
      origin = "https://example.test",
      body: unknown = { analysisId: fixtureId(2) },
    ) =>
      handler(
        new Request(url, {
          method: "POST",
          headers: { origin, "idempotency-key": "aa" },
          body: JSON.stringify(body),
        }),
        fixtureId(1),
      );
    expect((await send("https://other.test")).status).toBe(403);
    expect(getUserId).not.toHaveBeenCalled();
    getUserId.mockResolvedValueOnce(null);
    expect((await send()).status).toBe(401);
    expect((await send(undefined, { analysisId: "invalid" })).status).toBe(400);
    expect((await send(undefined, "a".repeat(2048))).status).toBe(400);
    expect(enqueue).not.toHaveBeenCalled();
    enqueue.mockResolvedValueOnce({ status: "missing" });
    expect((await send()).status).toBe(404);
    enqueue.mockResolvedValueOnce({ status: "conflict" });
    expect((await send()).status).toBe(409);
    const result = await send();
    expect(result.status).toBe(202);
    expect(await result.json()).toEqual({ data: { jobId: fixtureId(7) } });
    expect(enqueue).toHaveBeenLastCalledWith({
      ...job(fixtureId(1)),
      idempotencyKey: "aa",
      payload: { kind: "generate_concepts", analysisId: fixtureId(2) },
    });
  });
});

type CreateEnqueue = Parameters<typeof createDesignPost>[0]["enqueue"];
