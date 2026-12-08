# Staff workspace

Open `/dashboard` to view projects, `/dashboard/new` to capture an existing website or a manual business brief, and a project’s details to see its latest jobs. Creation records intake and assigns the creator a staff membership in one transaction. Intake does not fetch the website or enqueue analysis. Analysis and later workflows own their own enqueue operations.

## Run with fixtures

Use Node.js 22. Enable an in-memory workspace explicitly in mock mode.

```sh
SITEFORGE_MODE=mock SITEFORGE_DASHBOARD_FIXTURES=sample npm run dev -- --hostname 127.0.0.1
```

Use `empty` to start with an empty directory. Changes are shared within the local server process and reset when it restarts. Use fixture mode only for local review and tests. Without the fixture setting, mock mode stays anonymous.

## Supabase

Apply the foundation migration followed by `20261208000200_dashboard.sql`. Set `SITEFORGE_MODE=supabase`, `SUPABASE_URL`, and `SUPABASE_PUBLISHABLE_KEY`. Allow-list the app’s `/dashboard/auth/callback` URL in Supabase Auth and provision the staff Auth user and matching `staff_accounts` row. Staff request a sign-in link from the dashboard and open it in the same browser. The callback exchanges the PKCE code and writes the session cookies. API routes verify the user through the shared session reader and can write refreshed cookies.

The project list uses the caller’s RLS policies and opaque keyset pagination ordered by creation timestamp and UUID. The atomic creation RPC checks the caller’s roster entry and derives the membership actor from `auth.uid()`. The job RPCs check roster and project membership and select only `id` and `state`. In addition to the shared single-job endpoint, `GET /api/v1/projects/{id}/jobs` returns `data.items` with the latest 20 entries for the project, newest first. The dashboard reads this projection on entry and on refresh.

## Verification

The shared Vitest suite includes intake, authorization, isolation, and pagination checks. Build the app, then run the colocated browser suite against the production build with fixture data.

```sh
npm run build
npx playwright test --config src/modules/dashboard/playwright.config.ts
```

Set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to a compatible installed Chromium when using a system browser.

## Agent Manager

In the integrated local demo, sign in as staff, open a project, analyze the intake and approve a content snapshot. Under **Agent Manager**, choose Codex Cloud or Quick Generate, select one to three concepts and queue the request. The existing preview workflow still offers the Quick Generate template engine.

Agent Manager's commands and polling run against an in-memory, project-scoped fixture. The fixture simulates the attempt lifecycle, normalized activity, and source and validation evidence. The demo does not create a remote thread, Git branch, commit, artifact, or release. Set `SITEFORGE_GENERATION_FIXTURE_FAIL_FIRST=true` in the local demo to exercise known-failure retry. A revision creates a new request tied to its completed parent and approved snapshot. Cancellation before a fixture starts can be confirmed locally. A running attempt's cancellation is recorded and reconciled, and only verified completion evidence determines its result.

The dashboard-owned endpoint is `GET /api/v1/projects/{id}/generation?after={cursor}` for snapshots of history and cursor-based activity and `POST /api/v1/projects/{id}/generation` for start, retry, and cancellation commands. Commands require the existing same-origin guard and an Idempotency-Key. The existing staff session, roster, project access, and approval lookup guard both paths. The browser receives SiteForge attempt IDs and an observation indicator. Provider thread IDs and raw output stay server-side. No generation writes are enabled outside the integrated local demo.

The job panel refreshes after accepted enqueue requests and tracks active jobs with a single in-flight poll. The approval form uses the shared snapshot validator and requires fresh rights attestation after edits. Run the integrated Agent Manager browser checks with:

```sh
SITEFORGE_LOCAL_DEMO=true PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium npx playwright test --config src/modules/dashboard/playwright.config.ts
```

Agent 07 owns the removal of the QA-01 expected-failure annotation in the shared suite once the fix is verified.
