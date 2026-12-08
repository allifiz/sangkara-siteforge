import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import {
  branchForGeneration,
  type CodexCloudProvider,
} from "../../../contracts/generation";
import { createCliCodexCloudProvider } from "./cli";
import { createConfiguredCloudProvider } from "./index";

const taskId = "11111111-1111-4111-8111-111111111111";
const attemptId = "22222222-2222-4222-8222-222222222222";
const thread = "33333333-3333-4333-8333-333333333333";
const createdAt = "2026-12-08T00:00:00Z";
const dirs: string[] = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(
    dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

async function fixture(body: string, version = "0.176.0-alpha.39") {
  const dir = await mkdtemp(join(tmpdir(), "siteforge-codex-"));
  dirs.push(dir);
  const executable = join(dir, "fixture-cli");
  await writeFile(
    executable,
    `#!${process.execPath}
const args = process.argv.slice(2);
if (args[0] === "--version") {
  console.log("codex-cli ${version}");
  process.exit(0);
}
if (JSON.stringify(args.slice(0, 6)) !== JSON.stringify(["exec","--cloud","--env","sandbox","--json","--skip-git-repo-check"]) || args.length !== 7 || !args[6].includes("${branchForGeneration(taskId, attemptId)}") || process.env.SITEFORGE_FIXTURE_SECRET) process.exit(9);
${body}
`,
    { mode: 0o700 },
  );
  return createCliCodexCloudProvider({
    executable,
    version: "0.176.0-alpha.39",
    environmentId: "sandbox",
    workDirectory: dir,
    timeoutMs: 1000,
  });
}

function launchInput(): Parameters<CodexCloudProvider["launch"]>[0] {
  return {
    task: {
      id: taskId,
      projectId: taskId,
      requestedBy: taskId,
      approvedContentId: taskId,
      parentTaskId: null,
      provider: "codex_cloud",
      state: "running",
      createdAt,
    },
    attempt: {
      id: attemptId,
      taskId,
      number: 1,
      state: "running",
      repository: "studio/sandbox",
      baseCommit: "a".repeat(40),
      branch: branchForGeneration(taskId, attemptId),
      createdAt,
    },
    signal: new AbortController().signal,
    appendEvent: vi.fn(async () => {}),
  };
}

it("supports off and mock adapters without executing a CLI", async () => {
  expect(createConfiguredCloudProvider({})).toBeNull();
  expect(
    await createConfiguredCloudProvider({
      SITEFORGE_CODEX_CLOUD: "mock",
    })!.launch(launchInput()),
  ).toMatchObject({ kind: "reported_complete" });
});

it("pins the executable version before submitting", async () => {
  const provider = await fixture("process.exit(9)", "0.1.0");
  expect(await provider.launch(launchInput())).toEqual({
    kind: "not_started",
    reason: "version_mismatch",
  });
});

it("streams safe ordered metadata and does not inherit secrets", async () => {
  vi.stubEnv("SITEFORGE_FIXTURE_SECRET", "private-canary");
  const provider = await fixture(`
    const line = JSON.stringify({type:"thread.started",thread_id:"${thread}",private:"secret"}) + "\\n";
    process.stdout.write(line.slice(0,12));
    setTimeout(() => {
      process.stdout.write(line.slice(12));
      console.log(JSON.stringify({type:"item.completed",item:{type:"command_execution",command:"secret"}}));
      console.log(JSON.stringify({type:"turn.completed",usage:{input_tokens:0}}));
    }, 20);
  `);
  const input = launchInput();
  expect(await provider.launch(input)).toEqual({
    kind: "reported_complete",
    threadId: thread,
  });
  expect(
    vi.mocked(input.appendEvent).mock.calls.map(([event]) => event),
  ).toEqual([
    { kind: "thread_observed", threadId: thread },
    { kind: "activity", stage: "command" },
    { kind: "activity", stage: "turn_completed" },
  ]);
});

it.each([
  ["timeout", "setInterval(() => {}, 1000);"],
  ["invalid_stream", 'console.log("invalid JSON");'],
  ["cli_failed", "process.exitCode = 1;"],
  ["incomplete_stream", ""],
])("preserves the thread for reconciliation after %s", async (reason, body) => {
  const provider = await fixture(
    `console.log(JSON.stringify({type:"thread.started",thread_id:"${thread}"})); ${body}`,
  );
  expect(await provider.launch(launchInput())).toEqual({
    kind: "reconciliation_required",
    reason,
    threadId: thread,
  });
});

it("reports an aborted local wait without claiming remote cancellation", async () => {
  const provider = await fixture(
    `console.log(JSON.stringify({type:"thread.started",thread_id:"${thread}"})); setInterval(() => {}, 1000);`,
  );
  const controller = new AbortController();
  expect(
    await provider.launch({
      ...launchInput(),
      signal: controller.signal,
      appendEvent: async () => controller.abort(),
    }),
  ).toEqual({
    kind: "reconciliation_required",
    reason: "aborted",
    threadId: thread,
  });
});

it("stops local execution if the thread cannot be durably persisted", async () => {
  const provider = await fixture(
    `console.log(JSON.stringify({type:"thread.started",thread_id:"${thread}"})); setInterval(() => {}, 1000);`,
  );
  expect(
    await provider.launch({
      ...launchInput(),
      appendEvent: async () => {
        throw new Error("private storage error");
      },
    }),
  ).toEqual({
    kind: "reconciliation_required",
    reason: "event_store_failed",
    threadId: thread,
  });
});
