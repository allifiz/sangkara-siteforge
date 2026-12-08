import { z } from "zod";
import {
  branchForGeneration,
  generationAttempt,
  gitCommit,
  repositoryBranch,
  type GenerationAttempt,
  type GenerationRepositoryVerifier,
} from "../../../contracts/generation";
import { ProviderError, ProviderHttp, validated } from "../http";
import { generationSourceRoot } from "./store";

const shaObject = z.object({ sha: gitCommit });
const treeEntry = z.object({
  path: z.string().min(1).max(1024),
  type: z.string(),
  mode: z.string(),
  sha: gitCommit,
});
const tree = shaObject.extend({
  truncated: z.literal(false),
  tree: z.array(treeEntry).max(10_000),
});
const segment = /^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/;

export class GenerationSourceRejected extends Error {
  constructor() {
    super("GENERATION_SOURCE_REJECTED");
  }
}

function checkedDiff(
  before: z.infer<typeof tree>,
  after: z.infer<typeof tree>,
  authorizedRoot: string,
) {
  const entries = (snapshot: z.infer<typeof tree>) => {
    const map = new Map(snapshot.tree.map((entry) => [entry.path, entry]));
    if (map.size !== snapshot.tree.length) throw new GenerationSourceRejected();
    return map;
  };
  const previous = entries(before);
  const current = entries(after);
  let changes = 0;
  for (const path of new Set([...previous.keys(), ...current.keys()])) {
    const a = previous.get(path);
    const b = current.get(path);
    if (a?.sha === b?.sha && a?.mode === b?.mode && a?.type === b?.type)
      continue;
    // Directory SHAs change whenever descendants change. Validate leaf changes.
    if ((!a || a.type === "tree") && (!b || b.type === "tree")) continue;
    const safeFile = (entry: typeof a) =>
      !entry || (entry.type === "blob" && entry.mode === "100644");
    if (
      !path.startsWith(`${authorizedRoot}/`) ||
      !path.split("/").every((part) => segment.test(part)) ||
      !safeFile(a) ||
      !safeFile(b) ||
      ++changes > 300
    )
      throw new GenerationSourceRejected();
  }
  if (!changes) throw new GenerationSourceRejected();
}

export class GitHubGenerationRepository implements GenerationRepositoryVerifier {
  constructor(
    private readonly http: ProviderHttp,
    private readonly resolveRoot: (repository: string) => string | null,
  ) {}

  private target(raw: GenerationAttempt) {
    const attempt = generationAttempt.parse(raw);
    const path = generationSourceRoot.safeParse(
      this.resolveRoot(attempt.repository),
    );
    if (
      !path.success ||
      attempt.branch !== branchForGeneration(attempt.taskId, attempt.id)
    )
      throw new GenerationSourceRejected();
    return {
      attempt,
      path: path.data,
      base: `https://api.github.com/repos/${attempt.repository}`,
    };
  }

  async branchHead(attempt: GenerationAttempt, signal: AbortSignal) {
    const target = this.target(attempt);
    const repo = validated(
      z.object({ private: z.literal(true), full_name: z.string() }),
      await this.http.json(target.base, signal),
    );
    if (repo.full_name.toLowerCase() !== attempt.repository.toLowerCase())
      throw new GenerationSourceRejected();
    try {
      const ref = validated(
        z.object({
          ref: z.string(),
          object: shaObject.extend({ type: z.literal("commit") }),
        }),
        await this.http.json(
          `${target.base}/git/ref/heads/${attempt.branch}`,
          signal,
        ),
      );
      if (ref.ref !== `refs/heads/${attempt.branch}`)
        throw new GenerationSourceRejected();
      return ref.object.sha;
    } catch (error) {
      if (error instanceof ProviderError && error.status === 404) return null;
      throw error;
    }
  }

  async verify({
    attempt,
    signal,
    authorizedRoot,
  }: Parameters<GenerationRepositoryVerifier["verify"]>[0] & {
    authorizedRoot?: string;
  }) {
    const { base, path } = this.target(attempt);
    if (authorizedRoot !== undefined && authorizedRoot !== path)
      throw new GenerationSourceRejected();
    const head = await this.branchHead(attempt, signal);
    if (!head) return null;
    const compare = validated(
      z.object({
        status: z.string(),
        merge_base_commit: shaObject,
        base_commit: shaObject,
      }),
      await this.http.json(
        `${base}/compare/${attempt.baseCommit}...${head}?per_page=1`,
        signal,
      ),
    );
    if (
      compare.status !== "ahead" ||
      compare.merge_base_commit.sha !== attempt.baseCommit ||
      compare.base_commit.sha !== attempt.baseCommit
    )
      throw new GenerationSourceRejected();

    const loadCommit = async (sha: string) => {
      const commit = validated(
        shaObject.extend({
          tree: shaObject,
          parents: z.array(shaObject).optional(),
        }),
        await this.http.json(`${base}/git/commits/${sha}`, signal),
      );
      if (commit.sha !== sha) throw new GenerationSourceRejected();
      return commit;
    };
    const snapshot = async (sha: string) => {
      const response = await this.http.json(
        `${base}/git/trees/${sha}?recursive=1`,
        signal,
      );
      const parsed = tree.safeParse(response);
      if (!parsed.success || parsed.data.sha !== sha)
        throw new GenerationSourceRejected();
      return parsed.data;
    };

    // Bound history and check every introduced commit, including changes later reverted.
    let cursor = await loadCommit(head);
    let current = await snapshot(cursor.tree.sha);
    const final = current;
    for (let depth = 0; cursor.sha !== attempt.baseCommit; depth++) {
      if (depth >= 10 || cursor.parents?.length !== 1)
        throw new GenerationSourceRejected();
      cursor = await loadCommit(cursor.parents[0].sha);
      const previous = await snapshot(cursor.tree.sha);
      checkedDiff(previous, current, path);
      current = previous;
    }
    checkedDiff(current, final, path);

    // Ref movement during verification is ambiguous. A later pass starts again from the ref.
    if ((await this.branchHead(attempt, signal)) !== head) return null;
    return repositoryBranch.parse({
      repository: attempt.repository,
      name: attempt.branch,
      baseCommit: attempt.baseCommit,
      commit: head,
      verifiedAt: new Date().toISOString(),
    });
  }
}
