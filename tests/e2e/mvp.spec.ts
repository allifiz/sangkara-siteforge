import { expect, test, type APIRequestContext } from "@playwright/test";

test("integrates intake, worker, publication and an invited client's decision", async ({
  browser,
  baseURL,
  page,
}) => {
  test.skip(
    process.env.SITEFORGE_LOCAL_DEMO !== "true",
    "Run with the integrated demo server.",
  );
  const origin = baseURL!;
  const staff = page.request;
  const client = (await browser.newContext()).request;
  async function login(context: APIRequestContext, role: string) {
    const response = await context.post("/api/demo/session", {
      form: { role },
      headers: { origin },
      maxRedirects: 0,
    });
    expect(response.status()).toBe(303);
  }
  let sequence = 0;
  async function send(
    context: APIRequestContext,
    method: string,
    path: string,
    data?: unknown,
    key = `test-${sequence++}`,
  ) {
    const response = await context.fetch(`/api/v1${path}`, {
      method,
      data,
      headers: { origin, "idempotency-key": key },
    });
    expect(response.ok(), await response.text()).toBe(true);
    return (await response.json()).data;
  }

  await login(staff, "staff");
  const project = await send(staff, "POST", "/projects", {
    name: "Banyu Studio",
    input: {
      kind: "manual",
      description:
        "A hospitality studio for nature retreats. Offerings: rooms and guided tours.",
    },
  });
  const { id } = project;
  const workflow = `/projects/${id}/workflow`;
  const portal = `/portal/${id}`;
  await page.goto(`/dashboard/${id}`);
  await expect(
    page.getByRole("heading", { name: "Banyu Studio" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Analyze intake" }).click();
  await expect(
    page.getByRole("button", { name: "Generate concepts" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Generate concepts" }).click();
  const state = await send(staff, "GET", workflow);
  await expect
    .poll(async () => (await send(staff, "GET", workflow)).concepts.length)
    .toBe(3);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Approve content" }).click();
  await expect(
    page.getByRole("button", { name: "Render preview" }),
  ).toHaveCount(3);
  const { concepts, snapshots } = await send(staff, "GET", workflow);
  for (const concept of concepts) {
    const body = { conceptId: concept.id, approvedContentId: snapshots[0].id };
    const first = await send(
      staff,
      "POST",
      workflow,
      body,
      `render-${concept.id}`,
    );
    const again = await send(
      staff,
      "POST",
      workflow,
      body,
      `render-${concept.id}`,
    );
    expect(again.jobId).toBe(first.jobId);
    expect((await send(staff, "GET", `/jobs/${first.jobId}`)).state).toBe(
      "succeeded",
    );
  }
  const { previews } = await send(staff, "GET", workflow);
  expect(previews).toHaveLength(3);
  await login(client, "client");
  expect((await client.get(`/api/v1${workflow}`)).status()).toBe(404);
  expect(
    (await client.get(`/api/v1${portal}/previews/${concepts[0].id}`)).status(),
  ).toBe(404);
  for (const preview of previews) {
    await send(staff, "POST", `/publishing/${id}`, { previewId: preview.id });
    await send(staff, "PUT", `${portal}/previews/release`, {
      previewId: preview.id,
    });
  }
  const projected = await send(client, "GET", portal);
  expect(projected.concepts).toHaveLength(3);
  expect(projected.staff).toBeUndefined();
  const [concept] = projected.concepts;
  const browserClient = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  await login(browserClient.request, "client");
  const previewPage = await browserClient.newPage();
  const previewResponse = await previewPage.goto(concept.previewUrl);
  expect(previewResponse?.headers()["content-security-policy"]).toContain(
    "sandbox",
  );
  await expect(previewPage.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(
    previewPage.getByRole("img", {
      name: "Illustration of a hospitality retreat",
    }),
  ).toBeVisible();
  expect(
    await previewPage.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await previewPage.setViewportSize({ width: 1440, height: 900 });
  await expect(previewPage.getByRole("heading", { level: 1 })).toBeVisible();
  await send(client, "PUT", `${portal}/selection`, { conceptId: concept.id });
  await send(client, "POST", `${portal}/revisions`, {
    conceptId: concept.id,
    message: "Please expand the retreat details.",
  });
  const draft = await send(staff, "POST", `${portal}/proposals`, {
    body: {
      title: "Demo proposal",
      scope: "Design and content",
      investment: "Test amount",
      timeline: "Two weeks",
    },
  });
  await send(staff, "PUT", `${portal}/proposals/${draft.proposalId}/send`, {
    expectedVersion: draft.version,
  });
  await send(
    client,
    "PUT",
    `${portal}/proposals/${draft.proposalId}/decision`,
    { decision: "approved", expectedVersion: draft.version },
  );
  const result = await send(client, "GET", portal);
  expect(result.selection).toBe(concept.id);
  expect(result.revisions).toHaveLength(1);
  expect(result.proposal.state).toBe("approved");
  expect(state.analysis.result.business.name).toBe("Banyu Studio");
  const chosen = previews.find(
    (preview: { conceptId: string }) => preview.conceptId === concept.id,
  );
  await send(staff, "PUT", `${portal}/previews/revoke`, {
    previewId: chosen.id,
  });
  expect((await client.get(concept.previewUrl)).status()).toBe(404);
  await browserClient.close();
});

test("analyzes the offline website intake through the same queue", async ({
  request,
  baseURL,
}) => {
  test.skip(process.env.SITEFORGE_LOCAL_DEMO !== "true");
  const headers = { origin: baseURL! };
  const login = await request.post("/api/demo/session", {
    form: { role: "staff" },
    headers,
    maxRedirects: 0,
  });
  expect(login.status()).toBe(303);
  const project = await request.post("/api/v1/projects", {
    headers,
    data: {
      name: "Offline website",
      input: { kind: "website", url: "https://www.example.com" },
    },
  });
  expect(project.status()).toBe(201);
  const {
    data: { id },
  } = await project.json();
  const job = await request.post(`/api/v1/analysis/${id}`, {
    headers: { ...headers, "idempotency-key": "website-fixture" },
  });
  expect(job.status()).toBe(202);
  const state = await request.get(`/api/v1/projects/${id}/workflow`);
  expect(state.status()).toBe(200);
  const { data } = await state.json();
  expect(
    data.analysis.result.evidence.some(
      (item: { source: { kind: string } }) => item.source.kind === "website",
    ),
  ).toBe(true);
});
