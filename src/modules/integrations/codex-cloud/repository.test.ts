import { expect, it, vi } from "vitest";
import {
  branchForGeneration,
  type GenerationAttempt,
} from "../../../contracts/generation";
import { ProviderHttp } from "../http";
import {
  GitHubGenerationRepository,
  GenerationSourceRejected,
} from "./repository";

const taskId = "10000000-0000-4000-8000-000000000001";
const id = "10000000-0000-4000-8000-000000000002";
const baseCommit = "a".repeat(40);
const head = "b".repeat(40);
const baseTree = "c".repeat(40);
const headTree = "d".repeat(40);
const attempt: GenerationAttempt = {
  id,
  taskId,
  number: 1,
  state: "reconciling",
  repository: "studio/sandbox",
  baseCommit,
  branch: branchForGeneration(taskId, id),
  createdAt: "2026-12-08T00:00:00Z",
};

function fixture({
  path = "website/index.html",
  mode = "100644",
  move = false,
  diverged = false,
  truncated = false,
} = {}) {
  let refReads = 0;
  const transport = vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    const pathInRepo = url.pathname.replace("/repos/studio/sandbox", "");
    if (!pathInRepo)
      return Response.json({ private: true, full_name: "studio/sandbox" });
    if (pathInRepo === `/git/ref/heads/${attempt.branch}`) {
      return Response.json({
        ref: `refs/heads/${attempt.branch}`,
        object: {
          type: "commit",
          sha: ++refReads > 1 && move ? "e".repeat(40) : head,
        },
      });
    }
    if (pathInRepo === `/compare/${baseCommit}...${head}`) {
      return Response.json({
        status: diverged ? "diverged" : "ahead",
        base_commit: { sha: baseCommit },
        merge_base_commit: { sha: baseCommit },
      });
    }
    if (pathInRepo === `/git/commits/${baseCommit}`)
      return Response.json({ sha: baseCommit, tree: { sha: baseTree } });
    if (pathInRepo === `/git/commits/${head}`)
      return Response.json({
        sha: head,
        tree: { sha: headTree },
        parents: [{ sha: baseCommit }],
      });
    if (pathInRepo === `/git/trees/${baseTree}`)
      return Response.json({ sha: baseTree, truncated: false, tree: [] });
    if (pathInRepo === `/git/trees/${headTree}`)
      return Response.json({
        sha: headTree,
        truncated,
        tree: [{ path, mode, type: "blob", sha: "f".repeat(40) }],
      });
    return new Response(null, { status: 404 });
  });
  return new GitHubGenerationRepository(
    new ProviderHttp("fixture", transport),
    () => "website",
  );
}

const input = { attempt, signal: new AbortController().signal };

it("verifies the exact assigned commit and pinned base through GitHub reads", async () => {
  await expect(fixture().verify(input)).resolves.toMatchObject({
    name: attempt.branch,
    commit: head,
    baseCommit,
  });
});

it.each([
  { path: "website-other/index.html" },
  { path: "website/../index.html" },
  { path: "website/.env" },
  { mode: "120000" },
  { diverged: true },
  { truncated: true },
])("rejects unsafe GitHub evidence %j", async (options) => {
  await expect(fixture(options).verify(input)).rejects.toBeInstanceOf(
    GenerationSourceRejected,
  );
});

it("defers when the ref moves during independent verification", async () => {
  await expect(fixture({ move: true }).verify(input)).resolves.toBeNull();
});
