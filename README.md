# Sangkara SiteForge

Sangkara Karya’s internal platform for interpreting existing websites and creating responsive concepts that prospective clients can review.

## Run locally

Use Node.js 22 and npm. The shell and liveness endpoint run in credential-free mock mode by default.

```sh
npm ci
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000. The liveness endpoint is /api/v1/health. The foundation also provides shared contracts, an initial Supabase migration, and agent handoffs.

## Verify

```sh
npm run lint
npm run format:check
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

The browser suite starts the production build on loopback port 3100. If the browser download is unavailable, set PLAYWRIGHT_CHROMIUM_EXECUTABLE to the absolute path of a compatible installed Chromium. For Linux missing-library errors, install the runner's documented dependencies in the test environment before retrying.

On the foundation Cloud runner, the Playwright CDN returned HTTP 403 with `Domain forbidden`. The installed Chromium 156 passed both smoke tests in headless mode using:

```sh
PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium npm run test:e2e
```

## Engineering handoff

- [Product](docs/PRODUCT.md) and [roadmap](docs/ROADMAP.md)
- [Architecture](docs/ARCHITECTURE.md), [API](docs/API_CONTRACT.md), and [database](docs/DATABASE.md)
- [Security](docs/SECURITY.md) and [agent coordination](docs/AGENT_COORDINATION.md)

## Integrated MVP demo

Use Node.js 22, run `npm ci && npm run build`, then `npm run demo`. Open http://127.0.0.1:3102/demo from the machine running SiteForge. The demo runs the current migrations against a disposable in-memory PostgreSQL database. It creates test identities, uses an offline crawler fixture and deterministic design, and simulates publication. The app verifies authenticated membership and release state before serving sandboxed preview HTML. Demo data resets with the process.

1. Open the staff workspace and create a manual brief or use https://www.example.com as an offline website source.
2. Analyze the intake, generate three concepts, then review and approve the proposed copy and CC0 fixture asset in the project workflow.
3. Render each concept and simulate publication. In the review workspace, release the simulated previews.
4. Switch to the invited demo client, select a design, and request a revision. Switch back to staff to create and send a proposal. The invited demo client can record a test decision.

Keep the demo bound to loopback. Proposal decisions in this mode have no legal or external effect.

### Integration checks

```sh
npm run test:db
SITEFORGE_DESIGN_BROWSER=1 PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium npm test
PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium npm run test:e2e
PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium npx playwright test -c src/modules/dashboard/playwright.config.ts
PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium npx playwright test -c src/modules/portal/verification/playwright.config.ts
SITEFORGE_LOCAL_DEMO=true PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium npm run test:e2e -- mvp.spec.ts
```

### External worker

`npm run worker` starts the four durable queue handlers in Supabase mode. Set the sandbox Supabase URL and service credential, and set SITEFORGE_WORKER_STORAGE to a private, worker-owned directory. Import authorized assets under `assets/<project-id>/`. Generated HTML is stored under `previews/`. Use persistent private storage for retries. The runner simulates publication and keeps simulated URLs unavailable to the production portal. An external release requires verified deployment access, a separately approved publisher and artifact packaging, and real Supabase validation.

## Staging deployment guard

For sandbox hosting set SITEFORGE_DEPLOYMENT=staging and SITEFORGE_MODE=supabase with canonical HTTPS SUPABASE_URL and PORTAL_APP_ORIGIN. Use `npm run start:deployed` and `npm run worker:deployed` on generic hosts. Vercel startup requires an explicit deployed mode. The plain local launcher and CI support disposable fixtures even when testing a production build. Deployed launchers reject mock mode, local demo and dashboard fixture switches, and proposal decision overrides. Proposal decisions remain test-only in the local demo. Follow [staging acceptance criteria](docs/STAGING.md) before opening shared access.
