# Agent coordination

Agent 01 owns root configs, dependencies, the shell, src/contracts, src/server/auth, src/server/env*, docs, tasks, and the foundation migration. Feature agents own their listed directories and colocated unit tests. Agent 07 owns tests/ and .github/workflows/. Migration ranges below reserve unique numeric suffixes under the 2026120800 prefix. Use filenames such as 20261208000200_dashboard.sql and submit dependencies against the foundation migration. Keep changes additive on feature branches.

| Agent | Feature module             | App routes                                                       | Reserved migration versions   |
| ----- | -------------------------- | ---------------------------------------------------------------- | ----------------------------- |
| 02    | src/modules/dashboard/     | src/app/(staff)/, src/app/api/v1/projects/, src/app/api/v1/jobs/ | 20261208000200–20261208000299 |
| 03    | src/modules/crawler/       | src/app/api/v1/analysis/                                         | 20261208000300–20261208000399 |
| 04    | src/modules/design/        | src/app/api/v1/design/                                           | 20261208000400–20261208000499 |
| 05    | src/modules/integrations/  | src/app/api/v1/publishing/                                       | 20261208000500–20261208000599 |
| 06    | src/modules/portal/        | src/app/(client)/, src/app/api/v1/portal/                        | 20261208000600–20261208000699 |
| 07    | tests/, .github/workflows/ | None                                                             | None                          |

Use /dashboard and /portal as the top-level UI segments inside the route groups. Keep feature services behind public module entry points. Do not edit another agent's owned paths. Request shared dependency, API, schema, and root config changes through Agent 01. Coordinate migration or contract dependencies before merging. Keep integration suites independent from provider credentials. Use mock dependencies to keep each feature branch independently reviewable.

## Shared dependency requests

Agent 01 is the sole writer of package.json and package-lock.json. File a request in the feature PR or a linked issue with the package, requested version or range, runtime or development scope, reason, alternatives considered, and any peer or platform constraints. Agent 01 batches requests against current main, regenerates both files together with npm on Node.js 22, runs the shared checks, and publishes one dependency change. Feature agents can continue with adapters or fixtures and then rebase on the published dependency commit. Keep manifest and lockfile edits out of feature branches.
