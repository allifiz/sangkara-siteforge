import { expect, test } from "@playwright/test";

test("keeps privileged demo sign-in disabled by default", async ({
  request,
  baseURL,
}) => {
  test.skip(process.env.SITEFORGE_LOCAL_DEMO === "true");
  const response = await request.post("/api/demo/session", {
    headers: { origin: baseURL! },
    form: { role: "staff" },
    maxRedirects: 0,
  });
  expect(response.status()).toBe(404);
  expect(response.headers()["set-cookie"]).toBeUndefined();
  expect((await request.get("/api/v1/projects")).status()).toBe(401);
  if (process.env.SITEFORGE_QA_SUPABASE_MODE === "true") {
    expect((await request.get("/demo")).status()).toBe(404);
    expect((await request.get("/portal/demo")).status()).toBe(404);
  }
});

test("validates intake, recovers from a failed analysis, and deduplicates concurrent enqueue", async ({
  request,
  baseURL,
}) => {
  test.skip(process.env.SITEFORGE_LOCAL_DEMO !== "true");
  const headers = { origin: baseURL! };
  expect(
    (
      await request.post("/api/demo/session", {
        form: { role: "staff" },
        headers,
        maxRedirects: 0,
      })
    ).status(),
  ).toBe(303);
  expect(
    (
      await request.post("/api/v1/projects", {
        headers,
        data: { name: "", input: { kind: "website", url: "invalid" } },
      })
    ).status(),
  ).toBe(400);

  const created = await request.post("/api/v1/projects", {
    headers,
    data: {
      name: "Unavailable fixture",
      input: { kind: "website", url: "https://unavailable.example.test" },
    },
  });
  expect(created.status()).toBe(201);
  const { data: project } = await created.json();
  const jobs = `/api/v1/projects/${project.id}/jobs`;
  const analysis = `/api/v1/analysis/${project.id}`;
  const workflow = `/api/v1/projects/${project.id}/workflow`;
  const empty = await request.get(jobs);
  expect(empty.ok()).toBe(true);
  expect((await empty.json()).data.items).toEqual([]);

  const enqueue = (key: string) =>
    request.post(analysis, {
      headers: { ...headers, "idempotency-key": key },
    });
  const duplicates = await Promise.all([
    enqueue("same-analysis"),
    enqueue("same-analysis"),
  ]);
  expect(duplicates.map((response) => response.status())).toEqual([202, 202]);
  const [{ data: first }, { data: second }] = await Promise.all(
    duplicates.map((response) => response.json()),
  );
  expect(second.jobId).toBe(first.jobId);
  const job = await request.get(`/api/v1/jobs/${first.jobId}`);
  expect(job.ok()).toBe(true);
  expect((await job.json()).data.state).toMatch(/^(queued|failed)$/);
  const retry = await enqueue("retry-analysis");
  expect(retry.status()).toBe(202);
  expect((await retry.json()).data.jobId).not.toBe(first.jobId);
  const state = await request.get(workflow);
  expect(state.ok()).toBe(true);
  expect((await state.json()).data.analysis).toBeNull();
});

test("job activity updates after running analysis from the dashboard", async ({
  page,
  baseURL,
}) => {
  test.skip(process.env.SITEFORGE_LOCAL_DEMO !== "true");
  const headers = { origin: baseURL! };
  const login = await page.request.post("/api/demo/session", {
    headers,
    form: { role: "staff" },
    maxRedirects: 0,
  });
  expect(login.status()).toBe(303);
  const response = await page.request.post("/api/v1/projects", {
    headers,
    data: {
      name: "Job activity fixture",
      input: { kind: "manual", description: "A studio offering tours." },
    },
  });
  expect(response.status()).toBe(201);
  const { data: project } = await response.json();
  await page.goto(`/dashboard/${project.id}`);
  await expect(
    page.getByText("No jobs have been queued for this project."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Analyze intake" }).click();
  await expect(
    page.getByRole("button", { name: "Generate concepts" }),
  ).toBeVisible();

  const activity = page.locator("section").filter({
    has: page.getByRole("heading", { name: "Job activity" }),
  });
  const completed = activity.getByText("Completed", { exact: true });
  await activity.getByRole("button", { name: "Refresh" }).click();
  await expect(completed).toBeVisible();

  // A fresh project starts with an empty job list before its first analysis.
  const second = await page.request.post("/api/v1/projects", {
    headers,
    data: {
      name: "Automatic activity fixture",
      input: { kind: "manual", description: "A studio offering workshops." },
    },
  });
  expect(second.status()).toBe(201);
  const { data: freshProject } = await second.json();
  await page.goto(`/dashboard/${freshProject.id}`);
  await expect(
    page.getByText("No jobs have been queued for this project."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Analyze intake" }).click();
  await expect(
    page.getByRole("button", { name: "Generate concepts" }),
  ).toBeVisible();
  test.fail(true, "QA-01: Job activity currently requires a manual refresh.");
  await expect(completed).toBeVisible();
});

test("proposal decision retries preserve the response fields", async ({
  playwright,
  request,
  baseURL,
}) => {
  test.skip(process.env.SITEFORGE_LOCAL_DEMO !== "true");
  const headers = { origin: baseURL! };
  const client = await playwright.request.newContext({ baseURL });
  try {
    for (const [context, role] of [
      [request, "staff"],
      [client, "client"],
    ] as const) {
      const login = await context.post("/api/demo/session", {
        headers,
        form: { role },
        maxRedirects: 0,
      });
      expect(login.status()).toBe(303);
    }
    const project = await request.post("/api/v1/projects", {
      headers,
      data: {
        name: "Proposal retry fixture",
        input: { kind: "manual", description: "A studio offering design." },
      },
    });
    expect(project.status()).toBe(201);
    const {
      data: { id },
    } = await project.json();
    const proposals = `/api/v1/portal/${id}/proposals`;
    const draft = await request.post(proposals, {
      headers: { ...headers, "idempotency-key": "proposal-retry-fixture" },
      data: {
        body: {
          title: "Fixture proposal",
          scope: "Design",
          investment: "Test amount",
          timeline: "Two weeks",
        },
      },
    });
    expect(draft.status()).toBe(201);
    const {
      data: { proposalId, version },
    } = await draft.json();
    const proposal = `${proposals}/${proposalId}`;
    const sent = await request.put(`${proposal}/send`, {
      headers,
      data: { expectedVersion: version },
    });
    expect(sent.status()).toBe(200);

    const decide = () =>
      client.put(`${proposal}/decision`, {
        headers,
        data: { decision: "approved", expectedVersion: version },
      });
    const initial = await decide();
    const retry = await decide();
    expect(initial.status()).toBe(200);
    expect(retry.status()).toBe(200);
    const expected = await initial.json();
    expect(expected.data).toMatchObject({
      proposalId,
      state: "approved",
      version,
    });
    test.fail(
      true,
      "QA-02: Decision replay currently omits the proposal version.",
    );
    expect(await retry.json()).toEqual(expected);
  } finally {
    await client.dispose();
  }
});
