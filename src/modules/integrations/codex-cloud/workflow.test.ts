import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import type { GenerationLease } from "../../../contracts/generation";
import { disposableDatabase } from "../../mvp/database";
import {
  createMockGenerationWorker,
  mockGenerationSandbox,
} from "./mock-workflow";
import { enqueueGeneration, PostgresGenerationStore } from "./store";
import { generationArtifactPrefix } from "./context";
import { createCliGenerationProviderFactory } from "./cli";
import { createGenerationWorker } from "./worker";
import { verifiedCodexVersion } from "./config";
import { digest } from "../static-artifact";

type Database = Awaited<ReturnType<typeof disposableDatabase>>;
let db: Database;
let store: PostgresGenerationStore;
let directory: string;
const signal = new AbortController().signal;
const limits = { globalLimit: 1, perProjectLimit: 1, leaseSeconds: 60 };

function client(database: Database) {
  return {
    rpc(name: string, argumentsByName: Record<string, unknown>) {
      const params = Object.values(argumentsByName);
      const run = async () => {
        try {
          const args = Object.keys(argumentsByName)
            .map((key, i) => `${key} => $${i + 1}`)
            .join(",");
          const { rows } = await database.query<{ result: unknown }>(
            `select public.${name}(${args}) as result`,
            params,
          );
          return {
            data: rows[0].result === "" ? null : rows[0].result,
            error: null,
          };
        } catch (error) {
          return { data: null, error };
        }
      };
      return {
        then: (resolve: (result: unknown) => void) => run().then(resolve),
        abortSignal: (signal: AbortSignal) => {
          signal.throwIfAborted();
          return run();
        },
      };
    },
  } as unknown as Pick<SupabaseClient, "rpc">;
}

beforeAll(async () => {
  db = await disposableDatabase();
  store = new PostgresGenerationStore(client(db));
  directory = await mkdtemp(join(tmpdir(), "siteforge-generation-"));
}, 30_000);

beforeEach(async () => {
  await db.exec("truncate public.projects, auth.users cascade");
});

afterAll(async () => {
  if (db) await db.close();
  if (directory) await rm(directory, { recursive: true, force: true });
});

async function seed() {
  const [project, actor, snapshot, concept, analysis, sectionId] = Array.from(
    { length: 6 },
    randomUUID,
  );
  const viewport = { columns: 1, gapRem: 1, navigation: "collapsed" };
  const font = { family: "system-sans", weight: 400, sizeRem: 1 };
  const spec = {
    schemaVersion: 1,
    artDirection: "Clean editorial layout",
    composition: { hero: "split", contentMaxWidthPx: 1200, sectionGapRem: 3 },
    typography: { heading: { ...font, weight: 700, sizeRem: 3 }, body: font },
    palette: {
      background: "#ffffff",
      surface: "#eeeeee",
      text: "#222222",
      accent: "#105040",
      onAccent: "#ffffff",
    },
    ornaments: ["divider"],
    sections: [{ sectionId, layout: "split" }],
    responsive: { mobile: viewport, tablet: viewport, desktop: viewport },
  };
  const approved = {
    schemaVersion: 1,
    business: { name: "Approved fixture", offerings: [] },
    sections: [
      { id: sectionId, kind: "hero", heading: "Welcome", assetIds: [] },
    ],
    assets: [],
  };

  await db.query("insert into auth.users values ($1)", [actor]);
  await db.query("insert into public.staff_accounts values ($1)", [actor]);
  await db.query(
    "insert into public.projects (id,name,source_kind,source_value) values ($1,'Fixture','manual','private intake')",
    [project],
  );
  await db.query("insert into public.project_members values ($1,$2,'staff')", [
    project,
    actor,
  ]);
  await db.query(
    "insert into public.analyses (id,project_id,source_version,result) values ($1,$2,1,'{\"schemaVersion\":1}')",
    [analysis, project],
  );
  await db.query(
    "insert into public.concepts (id,project_id,analysis_id,position,name,specification) values ($1,$2,$3,1,'Approved concept',$4)",
    [concept, project, analysis, spec],
  );
  await db.query(
    "insert into public.approved_preview_content (id,project_id,content,approved_by) values ($1,$2,$3,$4)",
    [snapshot, project, approved, actor],
  );
  return {
    actor,
    input: {
      projectId: project,
      approvedContentId: snapshot,
      parentTaskId: null,
      idempotencyKey: "website",
      conceptId: concept,
    },
  };
}

const enqueue = (
  fixture: Awaited<ReturnType<typeof seed>>,
  key = fixture.input.idempotencyKey,
) =>
  enqueueGeneration(
    store,
    fixture.actor,
    { ...fixture.input, idempotencyKey: key },
    () => mockGenerationSandbox,
  );

async function expire(lease: GenerationLease) {
  await db.query(
    "update siteforge_private.jobs set lease_expires_at = clock_timestamp() - interval '1 second' where id = $1",
    [lease.task.id],
  );
}

it("queues and completes independent websites using durable events and isolated mock artifacts", async () => {
  const first = await seed();
  const second = await seed();
  const task = await enqueue(first);
  expect(task).toBeTruthy();
  expect(await enqueue(first)).toBe(task);
  expect(await enqueue(second)).not.toBe(task);
  expect(await enqueue({ ...first, actor: second.actor })).toBeNull();
  expect(
    await enqueue({
      ...first,
      input: { ...first.input, conceptId: second.input.conceptId },
    }),
  ).toBeNull();

  for (let phase = 0; phase < 6; phase++) {
    // A fresh composition on every poll proves no orchestration depends on process memory.
    expect(await createMockGenerationWorker(store, directory)(signal)).toBe(
      true,
    );
  }
  expect(await createMockGenerationWorker(store, directory)(signal)).toBe(
    false,
  );
  const result = await db.query<{
    state: string;
    task_id: string;
    id: string;
    project_id: string;
    thread_id: string;
    digest: string;
    delivery: { state: string; reason: string };
  }>(`select a.state, a.task_id, a.id, t.project_id, a.thread_id, a.artifact->>'sha256' as digest, a.delivery
    from siteforge_private.generation_attempts a join siteforge_private.generation_tasks t on t.id = a.task_id`);
  expect(result.rows).toHaveLength(2);
  for (const row of result.rows) {
    expect(row).toMatchObject({
      state: "succeeded",
      delivery: { state: "withheld", reason: "policy_denied" },
    });
    expect(row.thread_id).toBeTruthy();
    const path = join(
      directory,
      "generation",
      row.project_id,
      row.task_id,
      row.id,
    );
    expect(digest(await readFile(join(path, "index.html")))).toBe(row.digest);
    const manifest = await readFile(join(path, "manifest"), "utf8");
    expect(manifest).toContain("Approved concept");
    expect(manifest).not.toContain("private intake");
  }
  const progress = await store.progress(
    first.actor,
    first.input.projectId,
    task!,
  );
  expect(progress).toMatchObject({
    state: "succeeded",
    events: [{ sequence: 2, stage: "turn_completed" }],
  });
  expect(JSON.stringify(progress)).not.toContain(
    result.rows.find((row) => row.task_id === task)!.thread_id,
  );
  expect(
    await store.progress(second.actor, first.input.projectId, task!),
  ).toBeNull();
  expect(
    (
      await store.progress(first.actor, first.input.projectId, task!, {
        attemptId: progress!.attemptId!,
        sequence: 2,
      })
    )?.events,
  ).toEqual([]);
  const events = await db.query<{ sequence: number }>(
    "select sequence from siteforge_private.generation_events order by sequence",
  );
  expect(events.rows.map((row) => row.sequence)).toEqual([1, 1, 2, 2]);
}, 15_000);

it("reserves global and per-project slots and fences every stale write", async () => {
  const first = await seed();
  const second = await seed();
  await enqueue(first);
  await enqueue(first, "independent");
  await enqueue(second);
  await enqueue(second, "independent");
  const claimed = await Promise.all([
    store.claim(limits),
    store.claim(limits),
    store.claim(limits),
  ]);
  const initial = claimed.find((lease) => lease !== null)!;
  expect(claimed.filter(Boolean)).toHaveLength(1);
  const other = (await store.claim({ ...limits, globalLimit: 3 }))!;
  expect(other.task.projectId).not.toBe(initial.task.projectId);
  expect(await store.claim({ ...limits, globalLimit: 3 })).toBeNull();
  expect(await store.arm(initial)).toBe(true);
  expect(await store.arm(initial)).toBe(false);
  await expire(initial);
  const recovered = (await store.claim(limits))!;
  expect(recovered).toMatchObject({
    task: { id: initial.task.id, state: "reconciling" },
    attempt: { id: initial.attempt.id },
  });
  expect(recovered.token).not.toBe(initial.token);
  await expect(
    store.appendEvent(initial, { kind: "activity", stage: "working" }, signal),
  ).rejects.toMatchObject({ code: "LEASE_LOST" });
  await expect(
    store.recordLaunchOutcome(initial, {
      kind: "not_started",
      reason: "spawn_failed",
    }),
  ).rejects.toMatchObject({ code: "LEASE_LOST" });
  await store.defer(recovered);
  expect(await store.claim(limits)).toBeNull();
});

it("keeps cancellation after an ambiguous launch reserved and creates a new attempt only after known preflight failure", async () => {
  const fixture = await seed();
  await enqueue(fixture);
  const initial = (await store.claim(limits))!;
  expect(await store.arm(initial)).toBe(true);
  await store.recordLaunchOutcome(initial, {
    kind: "not_started",
    reason: "spawn_failed",
  });
  expect(await store.claim(limits)).toBeNull();
  await db.query(
    "update siteforge_private.jobs set available_at = clock_timestamp() where id = $1",
    [initial.task.id],
  );
  const replacement = (await store.claim(limits))!;
  expect(replacement.attempt).toMatchObject({ number: 2 });
  expect(replacement.attempt.branch).not.toBe(initial.attempt.branch);
  expect(generationArtifactPrefix(replacement)).not.toBe(
    generationArtifactPrefix(initial),
  );
  expect(await store.arm(replacement)).toBe(true);
  expect(
    await store.cancel(
      fixture.actor,
      fixture.input.projectId,
      replacement.task.id,
    ),
  ).toBe(true);
  await store.recordLaunchOutcome(replacement, {
    kind: "reconciliation_required",
    reason: "timeout",
    threadId: null,
  });
  await enqueue(fixture, "another website");
  expect(await store.claim(limits)).toBeNull();
  await db.query(
    "update siteforge_private.jobs set available_at = clock_timestamp() where id = $1",
    [initial.task.id],
  );
  const canceledObserver = (await store.claim(limits))!;
  expect(canceledObserver.task.state).toBe("cancel_requested");
  await expect(
    store.settleCancellation(canceledObserver),
  ).rejects.toMatchObject({ code: "STORE_UNAVAILABLE" });
  await store.defer(canceledObserver);
  expect(await store.claim(limits)).toBeNull();
});

it("passes a manifest-bound prompt to the CLI adapter and persists its normalized events", async () => {
  const fixture = await seed();
  const taskId = (await enqueue(fixture))!;
  const executable = join(directory, "fixture-codex");
  const thread = randomUUID();
  await writeFile(
    executable,
    `#!${process.execPath}
const args = process.argv.slice(2);
if (args[0] === "--version") {
  console.log("codex-cli ${verifiedCodexVersion}");
  process.exit(0);
}
const prompt = args[6];
if (!prompt.includes("${taskId}") || !prompt.includes("manifest") ||
    prompt.includes("Approved fixture") || prompt.includes("private intake")) process.exit(17);
console.log(JSON.stringify({type:"thread.started",thread_id:"${thread}"}));
console.log(JSON.stringify({type:"turn.completed"}));
`,
    { mode: 0o700 },
  );
  const run = createGenerationWorker({
    store,
    sandbox: () => mockGenerationSandbox,
    repository: {
      async branchHead() {
        return null;
      },
      async verify() {
        return null;
      },
    },
    authorizeAssets: {
      async authorization() {
        return null;
      },
      async read() {
        return null;
      },
    },
    async materialize(context) {
      expect(context.manifest.business.name).toBe("Approved fixture");
      return `${context.prefix}/manifest`;
    },
    provider: createCliGenerationProviderFactory({
      executable,
      version: verifiedCodexVersion,
      environmentId: "sandbox-fixture",
      timeoutMs: 3000,
      workDirectory: directory,
    }),
    validator: {
      async validate() {
        throw new Error("No verified ref in fixture");
      },
    },
  });
  expect(await run(signal)).toBe(true);
  expect(
    await store.progress(fixture.actor, fixture.input.projectId, taskId),
  ).toMatchObject({
    state: "reconciling",
    events: [{ stage: "turn_completed" }],
  });
  const { rows } = await db.query<{ thread_id: string }>(
    "select thread_id from siteforge_private.generation_attempts where task_id = $1",
    [taskId],
  );
  expect(rows[0].thread_id).toBe(thread);
});

it("accepts matched terminal evidence for an ambiguous launch without resubmitting", async () => {
  const fixture = await seed();
  await enqueue(fixture);
  const lease = (await store.claim(limits))!;
  const threadId = randomUUID();
  expect(await store.arm(lease)).toBe(true);
  await store.recordLaunchOutcome(lease, {
    kind: "reconciliation_required",
    reason: "event_store_failed",
    threadId,
  });
  await db.query(
    "update siteforge_private.jobs set available_at = clock_timestamp() where id = $1",
    [lease.task.id],
  );
  const observer = (await store.claim(limits))!;
  expect((await store.context(observer))?.threadId).toBe(threadId);
  const terminal = {
    state: "completed" as const,
    observedAt: new Date().toISOString(),
  };
  await expect(
    store.recordTerminalStatus(observer, {
      ...terminal,
      threadId: randomUUID(),
    }),
  ).rejects.toMatchObject({ code: "STORE_UNAVAILABLE" });
  await store.recordTerminalStatus(observer, { ...terminal, threadId });
  const run = createMockGenerationWorker(store, directory);
  expect(await run(signal)).toBe(true);
  expect(await run(signal)).toBe(true);
  const progress = await store.progress(
    fixture.actor,
    fixture.input.projectId,
    lease.task.id,
  );
  expect(progress).toMatchObject({
    state: "succeeded",
    attemptId: lease.attempt.id,
    attemptNumber: 1,
  });
});
