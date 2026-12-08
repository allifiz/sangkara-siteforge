# Sangkara SiteForge engineering

Use Node.js 22 and npm. Read the architecture, API contract, security, and coordination documents before changing a feature. The task files assign directories and migration ranges. Propose shared changes to the foundation maintainer before editing shared files.

Keep route handlers thin. Validate inputs with Zod and authorize against the requested project. Keep slow work in external workers and test through injected adapters. Use fixtures for test data and keep credentials out of source, logs, generated previews, and browser bundles. Production deployments and paid provisioning require explicit authorization.

Before handoff run npm ci, npm run lint, npm run format:check, npm run typecheck, npm test, npm run build, and npm run test:e2e. Report environment-specific blockers alongside exact commands and results.

Submit dependency requests through the workflow in docs/AGENT_COORDINATION.md. Agent 01 updates package.json and package-lock.json together.
