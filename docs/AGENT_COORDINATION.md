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

## Sprint 2 sequencing

Agents 02, 03, 04, 05 and 06 may start concurrently from the staging-readiness contracts. Agent 01 owns src/contracts/, shared auth and environment policies, dependency files and cross-feature migrations. Keep existing merge history intact. Reserve 20261208000800–20261208000899 for Agent 05 protected delivery, and 20261208000900–20261208000999 for Agent 06 portal and QA-02. Agent 01 coordinates any later generation storage migration after those ranges. Do not rewrite migrations already applied by QA.

Agent 02 owns staff UI and staff auth routes. Agent 03 owns crawler extraction and worker network behavior. Agent 04 owns Quick Generate maintenance and authorized thumbnail derivatives. V2 implementation is deferred. Agent 05 owns backing storage, worker integration, and protected preview origin. Agent 06 owns client auth, proposal contracts, and release and thumbnail UI. Keep shared provider, renderer and portal boundaries fixture-testable until sandbox infrastructure is available. Agent 07 owns CI and QA fixtures and removes expected-failure annotations with the relevant owner once the fixes pass.

## Codex Cloud ownership

Agent 01 owns src/contracts/generation.ts, the cross-module provider boundary and shared configuration decisions. Agent 05 owns the dedicated Codex Cloud worker, adapters, repository verification, durable job storage and launch authorization. Agree additive migration versions with Agent 01 before writing them. Agent 02 owns the Agent Manager routes and rendering. Agent 07 owns the independent validation policy, cross-module regression suites, and release acceptance evidence. Keep build validation separate from the credentialed worker. Agents can work concurrently with the mock and contract fixtures. Live sandbox interoperability requires a separately authorized environment, CLI session and verification infrastructure.

Land PRs #8, #9, and #10 in that order on integration/siteforge-mvp. Recheck diffs and CI as the shared base advances. Codex Cloud implementation reuses the existing queue, GitHub integration, protected preview and asset authorization boundaries.
