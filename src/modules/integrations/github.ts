import { createHash } from "node:crypto";
import { z } from "zod";
import { ProviderError, ProviderHttp, validated } from "./http";
import type { StaticFile } from "./static-artifact";

const sha = z.string().regex(/^[0-9a-f]{40}$/);
const gitObject = z.object({ sha });
const ref = z.object({ object: gitObject });
const commit = z.object({ tree: gitObject });
const tree = z.object({
  truncated: z.literal(false),
  tree: z.array(
    z.object({ path: z.string(), type: z.string(), mode: z.string(), sha }),
  ),
});

function blobSha(file: StaticFile) {
  const contents = Buffer.from(file.base64, "base64");
  return createHash("sha1")
    .update(`blob ${contents.length}\0`)
    .update(contents)
    .digest("hex");
}

export interface PreviewArchive {
  archive(
    operation: string,
    files: StaticFile[],
    signal: AbortSignal,
  ): Promise<void>;
}

export class GitHubPreviewArchive implements PreviewArchive {
  private readonly url: string;
  constructor(
    repository: string,
    private readonly http: ProviderHttp,
  ) {
    const name = z
      .string()
      .regex(/^[a-zA-Z0-9_-]+\/[a-zA-Z0-9_.-]+$/)
      .parse(repository);
    if (name.endsWith("/.") || name.endsWith("/.."))
      throw new TypeError("Invalid repository");
    this.url = `https://api.github.com/repos/${name}`;
  }

  async archive(operation: string, files: StaticFile[], signal: AbortSignal) {
    z.string()
      .regex(/^[a-f0-9]{64}$/)
      .parse(operation);
    const branch = `heads/siteforge-preview/${operation}`;
    const get = (path: string) => this.http.json(`${this.url}${path}`, signal);
    const post = (path: string, data: unknown) =>
      this.http.json(`${this.url}${path}`, signal, {
        method: "POST",
        body: JSON.stringify(data),
      });
    validated(z.object({ private: z.literal(true) }), await get(""));
    const expected = new Map(files.map((file) => [file.path, blobSha(file)]));

    const reconcile = async () => {
      let current;
      try {
        current = validated(ref, await get(`/git/ref/${branch}`));
      } catch (error) {
        if (error instanceof ProviderError && error.status === 404)
          return false;
        throw error;
      }
      const existing = validated(
        commit,
        await get(`/git/commits/${current.object.sha}`),
      );
      const entries = validated(
        tree,
        await get(`/git/trees/${existing.tree.sha}?recursive=1`),
      ).tree.filter(({ type }) => type !== "tree");
      if (
        entries.length !== expected.size ||
        new Set(entries.map(({ path }) => path)).size !== expected.size ||
        entries.some(
          ({ path, sha, mode, type }) =>
            expected.get(path) !== sha || mode !== "100644" || type !== "blob",
        )
      ) {
        throw new ProviderError("OPERATION_CONFLICT", false);
      }
      return true;
    };

    if (await reconcile()) return;
    const entries = [];
    for (const file of files) {
      const blob = validated(
        gitObject,
        await post("/git/blobs", { content: file.base64, encoding: "base64" }),
      );
      if (blob.sha !== expected.get(file.path))
        throw new ProviderError("INVALID_PROVIDER_RESPONSE", false);
      entries.push({
        path: file.path,
        mode: "100644",
        type: "blob",
        sha: blob.sha,
      });
    }
    const snapshot = validated(
      gitObject,
      await post("/git/trees", { tree: entries }),
    );
    // Fixed metadata makes repeated creation of this content-addressed commit converge.
    const identity = {
      name: "SiteForge",
      email: "siteforge@users.noreply.github.com",
      date: "2000-01-01T00:00:00Z",
    };
    const created = validated(
      gitObject,
      await post("/git/commits", {
        message: `SiteForge preview ${operation}`,
        tree: snapshot.sha,
        parents: [],
        author: identity,
        committer: identity,
      }),
    );
    try {
      const result = validated(
        ref,
        await post("/git/refs", { ref: `refs/${branch}`, sha: created.sha }),
      );
      if (result.object.sha !== created.sha)
        throw new ProviderError("OPERATION_CONFLICT", false);
    } catch (error) {
      if (!signal.aborted && (await reconcile())) return;
      if (
        error instanceof ProviderError &&
        (error.status === 422 || error.status === 409)
      ) {
        throw new ProviderError("PROVIDER_UNAVAILABLE", true);
      }
      throw error;
    }
  }
}
