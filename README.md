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
