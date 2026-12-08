import { createHash, randomUUID } from "node:crypto";
import { link, mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { chromium } from "playwright";
import { z } from "zod";
import {
  gitCommit,
  type GenerationArtifactValidator,
} from "../../../contracts/generation";
import { matchesRasterMedia } from "../../design/renderer";
import { ProviderHttp, validated } from "../http";
import { digest } from "../static-artifact";
import { boundedFile } from "./sandbox-assets";

import { SandboxArtifactRejected } from "./worker";
const tags = new Set(
  "html head title meta body header nav main section article aside footer h1 h2 h3 h4 p div span strong em small ul ol li figure figcaption img a link br hr".split(
    " ",
  ),
);
const textAttribute =
  /^(?:lang|id|class|alt|width|height|aria-label|aria-hidden|loading)$/;
const imageTypes = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  avif: "image/avif",
} as const;
type ImageExtension = keyof typeof imageTypes;
type Files = Map<string, { bytes: Buffer; type: string }>;
const fixtureOrigin = "https://sandbox-preview.invalid";

function validateHtml(html: string, files: Files) {
  const tokens = html.matchAll(
    /<!doctype html>|<\/?([a-z][a-z0-9]*)\b([^<>]*)>|[<>]/gi,
  );
  for (const match of tokens) {
    if (/^<!doctype html>$/i.test(match[0])) continue;
    const tag = match[1]?.toLowerCase();
    if (!tag || !tags.has(tag)) throw new SandboxArtifactRejected();
    const attrs = new Map<string, string>();
    const leftovers = match[2].replace(
      /\s+([a-z][a-z0-9-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi,
      (_, name: string, double: string, single: string) => {
        name = name.toLowerCase();
        if (attrs.has(name)) throw new SandboxArtifactRejected();
        attrs.set(name, double ?? single);
        return "";
      },
    );
    if (leftovers.trim() || (match[0].startsWith("</") && attrs.size))
      throw new SandboxArtifactRejected();
    for (const [name, value] of attrs) {
      if (textAttribute.test(name) && !/[<>]/.test(value)) continue;
      if (tag === "a" && name === "href" && /^#[A-Za-z0-9_-]*$/.test(value))
        continue;
      if (
        tag === "img" &&
        name === "src" &&
        files.get(value)?.type.startsWith("image/")
      )
        continue;
      if (tag === "link" && name === "rel" && value === "stylesheet") continue;
      if (
        tag === "link" &&
        name === "href" &&
        files.get(value)?.type === "text/css"
      )
        continue;
      if (
        tag === "meta" &&
        name === "charset" &&
        value.toLowerCase() === "utf-8"
      )
        continue;
      if (tag === "meta" && name === "name" && value === "viewport") continue;
      if (
        tag === "meta" &&
        name === "content" &&
        attrs.get("name") === "viewport" &&
        value === "width=device-width, initial-scale=1"
      )
        continue;
      throw new SandboxArtifactRejected();
    }
    if (
      !match[0].startsWith("</") &&
      tag === "img" &&
      (!attrs.has("src") || !attrs.has("alt"))
    )
      throw new SandboxArtifactRejected();
    if (
      tag === "link" &&
      (attrs.get("rel") !== "stylesheet" || !attrs.has("href"))
    )
      throw new SandboxArtifactRejected();
  }
  if (
    !/<meta\s+name=["']viewport["']\s+content=["']width=device-width, initial-scale=1["']>/i.test(
      html,
    )
  )
    throw new SandboxArtifactRejected();
}

export function inspectSandboxFiles(
  files: Files,
  approvedImages: Map<string, string>,
) {
  const html = files.get("index.html");
  if (!html || html.type !== "text/html") throw new SandboxArtifactRejected();
  for (const { bytes, type } of files.values()) {
    if (type.startsWith("image/")) {
      if (
        approvedImages.get(digest(bytes)) !== type ||
        !matchesRasterMedia(bytes, type)
      )
        throw new SandboxArtifactRejected();
    } else {
      let text;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      } catch {
        throw new SandboxArtifactRejected();
      }
      if (
        /(?:-----BEGIN [A-Z ]*PRIVATE KEY|github_pat_|ghp_|sb_secret_|sk-proj-)/i.test(
          text,
        ) ||
        /[\u0000-\u0008]/.test(text)
      )
        throw new SandboxArtifactRejected();
      if (
        type === "text/css" &&
        /[\\]|@(?:import|font-face|namespace)|\b(?:url|(?:-webkit-)?image-set|image)\s*\(/i.test(
          text.replace(/\/\*[\s\S]*?\*\//g, ""),
        )
      )
        throw new SandboxArtifactRejected();
    }
  }
  validateHtml(html.bytes.toString("utf8"), files);
}

async function responsiveCheck(
  files: Files,
  executablePath: string,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const browser = await chromium.launch({
    executablePath,
    args: ["--host-resolver-rules=MAP * ~NOTFOUND"],
    chromiumSandbox: true,
    timeout: 15_000,
    env: { PATH: "/usr/local/bin:/usr/bin:/bin", LANG: "C.UTF-8" },
  });
  const stop = () => {
    void browser.close().catch(() => undefined);
  };
  signal.addEventListener("abort", stop, { once: true });
  try {
    signal.throwIfAborted();
    const page = await browser.newPage({
      javaScriptEnabled: false,
      serviceWorkers: "block",
    });
    let denied = false;
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      const file =
        url.origin === fixtureOrigin && !url.search
          ? files.get(url.pathname.slice(1))
          : undefined;
      if (!file) {
        denied = true;
        return route.abort();
      }
      await route.fulfill({
        body: file.bytes,
        headers: {
          "Content-Type": file.type,
          "Content-Security-Policy":
            "default-src 'none'; img-src 'self'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
          "X-Content-Type-Options": "nosniff",
        },
      });
    });
    for (const width of [320, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${fixtureOrigin}/index.html`, { timeout: 8_000 });
      const heading = page.locator("h1");
      if (
        denied ||
        (await heading.count()) !== 1 ||
        !(await heading.isVisible()) ||
        (await page.evaluate(() => document.documentElement.scrollWidth)) >
          width
      )
        throw new SandboxArtifactRejected();
    }
  } finally {
    signal.removeEventListener("abort", stop);
    await browser.close();
  }
}

export function sandboxValidator(
  http: ProviderHttp,
  repository: string,
  root: string,
  directory: string,
  chromiumPath: string,
) {
  const endpoint = `https://api.github.com/repos/${repository}/git`;
  return {
    async validate(
      input: Parameters<GenerationArtifactValidator["validate"]>[0] & {
        artifactPrefix: string;
        approvedAssets: { sha256: string; mediaType: string }[];
      },
    ) {
      const { source, attempt, projectId, signal } = input;
      if (source.repository !== repository || source.name !== attempt.branch)
        throw new SandboxArtifactRejected();
      const sha = z.object({ sha: gitCommit });
      const commit = validated(
        sha.extend({ tree: sha }),
        await http.json(`${endpoint}/commits/${source.commit}`, signal),
      );
      if (commit.sha !== source.commit) throw new SandboxArtifactRejected();
      const tree = validated(
        sha.extend({
          truncated: z.literal(false),
          tree: z.array(
            z.object({
              path: z.string(),
              mode: z.string(),
              type: z.string(),
              sha: gitCommit,
              size: z.number().optional(),
            }),
          ),
        }),
        await http.json(
          `${endpoint}/trees/${commit.tree.sha}?recursive=1`,
          signal,
        ),
      );
      if (tree.sha !== commit.tree.sha) throw new SandboxArtifactRejected();
      const entries = tree.tree.filter(({ path }) =>
        path.startsWith(`${root}/`),
      );
      if (!entries.length || entries.length > 50)
        throw new SandboxArtifactRejected();
      const files: Files = new Map();
      let total = 0;
      for (const entry of entries) {
        const path = entry.path.slice(root.length + 1);
        const extension = path.split(".").at(-1)! as ImageExtension;
        const type =
          path === "index.html"
            ? "text/html"
            : path.endsWith(".css")
              ? "text/css"
              : Object.hasOwn(imageTypes, extension)
                ? imageTypes[extension]
                : null;
        if (
          !type ||
          !/^[A-Za-z0-9_-]+\.[a-z]+$/.test(path) ||
          files.has(path) ||
          entry.type !== "blob" ||
          entry.mode !== "100644" ||
          entry.size === undefined ||
          entry.size < 1 ||
          entry.size > 1_000_000 ||
          (total += entry.size) > 5_000_000
        )
          throw new SandboxArtifactRejected();
        const blob = validated(
          sha.extend({ encoding: z.literal("base64"), content: z.string() }),
          await http.json(`${endpoint}/blobs/${entry.sha}`, signal),
        );
        const bytes = Buffer.from(blob.content, "base64");
        if (
          bytes.length !== entry.size ||
          blob.sha !== entry.sha ||
          createHash("sha1")
            .update(`blob ${bytes.length}\0`)
            .update(bytes)
            .digest("hex") !== entry.sha
        )
          throw new SandboxArtifactRejected();
        files.set(path, { bytes, type });
      }
      inspectSandboxFiles(
        files,
        new Map(
          input.approvedAssets.map((asset) => [asset.sha256, asset.mediaType]),
        ),
      );
      await responsiveCheck(files, chromiumPath, signal);
      const bundle = Buffer.from(
        JSON.stringify({
          files: Array.from(files, ([path, { bytes }]) => ({
            path,
            base64: bytes.toString("base64"),
          })).sort((a, b) => a.path.localeCompare(b.path)),
        }),
      );
      const target = join(directory, input.artifactPrefix, "artifact.json");
      await mkdir(dirname(target), { recursive: true, mode: 0o700 });
      const temporary = `${target}.${randomUUID()}.tmp`;
      try {
        await writeFile(temporary, bundle, { flag: "wx", mode: 0o600, signal });
        try {
          await link(temporary, target);
        } catch (error) {
          if (
            (error as NodeJS.ErrnoException).code !== "EEXIST" ||
            !(await boundedFile(target, 8_000_000, signal)).equals(bundle)
          )
            throw error;
        }
      } finally {
        await rm(temporary, { force: true });
      }
      return {
        id: attempt.id,
        attemptId: attempt.id,
        projectId,
        source,
        sha256: digest(bundle),
        validation: {
          runId: randomUUID(),
          policyVersion: "sandbox-static-v1",
          checkedAt: new Date().toISOString(),
          security: "passed",
          build: "passed",
          responsive: "passed",
        } as const,
      };
    },
  };
}
