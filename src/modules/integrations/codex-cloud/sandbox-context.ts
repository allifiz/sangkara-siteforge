import { createHash } from "node:crypto";
import { z } from "zod";
import { gitCommit } from "../../../contracts/generation";
import { ProviderError, ProviderHttp, validated } from "../http";
import type { prepareGenerationContext } from "./context";

const sha = z.object({ sha: gitCommit });
const blobSha = (bytes: Uint8Array) =>
  createHash("sha1")
    .update(`blob ${bytes.length}\0`)
    .update(bytes)
    .digest("hex");

export function sandboxContextWriter(
  http: ProviderHttp,
  repository: string,
  baseCommit: string,
) {
  const endpoint = `https://api.github.com/repos/${repository}`;
  return async (
    context: NonNullable<Awaited<ReturnType<typeof prepareGenerationContext>>>,
    signal: AbortSignal,
  ) => {
    const [, , task, attempt] = context.prefix.split("/");
    const branch = `siteforge/context/${task}/${attempt}`;
    const ref = `refs/heads/${branch}`;
    const repo = validated(
      z.object({ private: z.literal(true), full_name: z.string() }),
      await http.json(endpoint, signal),
    );
    if (repo.full_name.toLowerCase() !== repository.toLowerCase())
      throw new Error("Sandbox identity mismatch");

    const files = [
      {
        path: "siteforge-context/manifest.json",
        bytes: Buffer.from(JSON.stringify(context.manifest)),
      },
      ...context.assets.map((asset) => ({
        path: `siteforge-context/assets/${asset.assetId}`,
        bytes: Buffer.from(asset.bytes),
      })),
    ];
    const expected = new Map(
      files.map(({ path, bytes }) => [path, blobSha(bytes)]),
    );
    async function existing() {
      let head;
      try {
        head = validated(
          z.object({
            ref: z.literal(ref),
            object: sha.extend({ type: z.literal("commit") }),
          }),
          await http.json(`${endpoint}/git/ref/heads/${branch}`, signal),
        );
      } catch (error) {
        if (error instanceof ProviderError && error.status === 404) return null;
        throw error;
      }
      const commit = validated(
        sha.extend({ tree: sha, parents: z.tuple([sha]) }),
        await http.json(`${endpoint}/git/commits/${head.object.sha}`, signal),
      );
      const tree = validated(
        sha.extend({
          truncated: z.literal(false),
          tree: z.array(
            z.object({
              type: z.string(),
              mode: z.string(),
              path: z.string(),
              sha: gitCommit,
            }),
          ),
        }),
        await http.json(
          `${endpoint}/git/trees/${commit.tree.sha}?recursive=1`,
          signal,
        ),
      );
      const entries = tree.tree.filter((item) => item.type !== "tree");
      if (
        commit.sha !== head.object.sha ||
        commit.parents[0].sha !== baseCommit ||
        tree.sha !== commit.tree.sha ||
        entries.length !== expected.size ||
        new Set(entries.map(({ path }) => path)).size !== expected.size ||
        entries.some(
          (item) =>
            item.type !== "blob" ||
            item.mode !== "100644" ||
            expected.get(item.path) !== item.sha,
        )
      ) {
        throw new Error(
          "Sandbox context ref conflicts with the approved snapshot",
        );
      }
      return commit.sha;
    }
    const previous = await existing();
    if (previous) return `${branch}/${previous}`;
    const post = (path: string, data: unknown) =>
      http.json(`${endpoint}/git/${path}`, signal, {
        method: "POST",
        body: JSON.stringify(data),
      });
    const entries = [];
    for (const { path, bytes } of files) {
      const blob = validated(
        sha,
        await post("blobs", {
          content: bytes.toString("base64"),
          encoding: "base64",
        }),
      );
      if (blob.sha !== expected.get(path))
        throw new Error("Sandbox blob digest mismatch");
      entries.push({ path, mode: "100644", type: "blob", sha: blob.sha });
    }
    const tree = validated(sha, await post("trees", { tree: entries }));
    const commit = validated(
      sha,
      await post("commits", {
        message: "Stage approved SiteForge sandbox context",
        tree: tree.sha,
        parents: [baseCommit],
      }),
    );
    try {
      await post("refs", { ref, sha: commit.sha });
    } catch (error) {
      if (!(
        error instanceof ProviderError && [409, 422].includes(error.status ?? 0)
      ))
        throw error;
    }
    const ready = await existing();
    if (!ready) throw new Error("Sandbox context ref unavailable");
    return `${branch}/${ready}`;
  };
}
