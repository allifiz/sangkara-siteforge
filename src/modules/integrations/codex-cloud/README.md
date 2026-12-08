# Codex Cloud generation worker

The dedicated worker uses the existing PostgreSQL jobs table for queue state, attempts, backoff and leases. Migration `20261208001000_codex_cloud_generation.sql` adds private generation records and service-only RPCs. `enqueueGeneration` accepts a verified staff actor and project-scoped snapshot and concept IDs. It loads the design from the database and resolves the sandbox repository and pinned base through worker-owned configuration. Browser callers provide only project input and an idempotency key. A revision uses a new key and a parent task in the same project. Staff routes can call `progress` with the latest attempt ID and event sequence and use `cancel` to record an intent. The projection omits raw process output and thread IDs.

## Run a disposable mock

Run `npm ci` and `npx vitest run src/modules/integrations/codex-cloud` under Node.js 22 for an offline workflow. The PostgreSQL fixture exercises enqueue, claim, normalized events, branch verification fixtures, validator handoff, isolated artifacts and withheld delivery. One test runs the pinned adapter against a local fixture executable. GitHub tests use injected HTTP responses.

For a persistent mock, apply all migrations to a disposable loopback Supabase stack. Configure a fixture service credential and a private directory, then run the dedicated worker.

```sh
export SITEFORGE_CODEX_CLOUD=mock
export SITEFORGE_CODEX_MOCK_DATABASE_URL=http://127.0.0.1:54321
export SITEFORGE_CODEX_MOCK_STORAGE=/var/lib/siteforge-generation/fixtures
# Inject SITEFORGE_CODEX_MOCK_DATABASE_KEY through the fixture secret store.
./node_modules/.bin/tsx src/modules/integrations/codex-cloud/run.ts
```

Submit a staff-authorized task through the server-side `enqueueGeneration` adapter using `mockGenerationSandbox` as the resolver. Seed an approved snapshot and a concept with matching section IDs. The standalone runner accepts snapshots without assets. To exercise assets with credentials absent, inject a fixture `GenerationAssetAccess` backed by current mock authorizations and digest-checked private bytes. Mock artifacts are written under `generation/<project>/<task>/<attempt>/` and the delivery result is withheld with `policy_denied`.

`SITEFORGE_CODEX_GLOBAL_LIMIT` and `SITEFORGE_CODEX_PROJECT_LIMIT` default to one. Use identical limits across all processes serving the same database. Admission serializes slot checks and reservations in PostgreSQL. A repeated idempotency key for identical input returns the first task. A fresh attempt gets a new ref and artifact path. Reconciliation and validation reuse the attempt. Known transient pre-launch failures use the queue backoff and a three-attempt limit. Pin mismatch and authorization denial fail without a retry.

## Failure handling and protected delivery

The worker checks that the assigned branch is absent and commits a one-time launch reservation before invoking the provider. With an expired lease before reservation, a new worker can safely prepare the same attempt. After reservation, a crash, timeout, malformed stream or ambiguous exit moves the attempt to reconciliation and retains its slot. A pushed ref may be recorded as evidence. It cannot promote an ambiguous run to validation. Attempts without sufficient evidence remain reserved and are checked again after 30 seconds. Inspect the task's safe resolution code and use the private attempt and thread IDs for operator investigation. A restart alone cannot resolve an ambiguous submission. The worker can accept matched terminal evidence from an independently verified read-only observer, which is disconnected by default. No remote cancellation or resume command is used.

GitHub verifies the assigned ref, pinned base, and exact commit through read-only requests. It compares the tree of each introduced commit in a linear history of up to ten commits. Changes outside the authorized directory, symlinks, submodules, executable files and incomplete trees are rejected. Ref movement during verification defers the result. The validator receives the persisted commit and a deterministic attempt artifact prefix. Its output must match the project, attempt and verified source and include security, build and responsive outcomes. Independent validator implementations should make writes idempotent under that prefix. Generation writes `DeploymentResult` as withheld. Any subsequent release must use the existing protected origin and current asset and viewer authorization checks.

## Azure VPS installation and CLI authentication

These steps apply after approval of a dedicated sandbox VPS and identity. The runner defaults to `off`. See [the controlled live sandbox runbook](../../../../docs/CODEX_LIVE_SANDBOX.md) for staging configuration and acceptance.

1. On the approved Ubuntu VPS, create a dedicated, unprivileged service account `siteforge-generation` with a private home and a private working directory outside all repositories. Install Node.js 22 with your approved package source. Give the service account access to a read-only SiteForge checkout pinned to the reviewed commit. Run `npm ci` in that checkout.
2. Install the pinned CLI from the approved npm registry into a versioned directory. Restrict writes to the installer. Resolve the actual launcher path and verify the exact version under the same user, working directory and PATH that the worker will use.

   ```sh
   npm install --prefix /opt/siteforge-codex/0.176.0-alpha.39 @openai/codex@0.176.0-alpha.39
   /opt/siteforge-codex/0.176.0-alpha.39/node_modules/.bin/codex --version
   # Expected output is codex-cli 0.176.0-alpha.39
   ```

3. Sign in interactively as the service account using the separately authorized sandbox Codex account. Inspect `codex login --help` on the pinned binary first. If the pinned release and workspace support device authorization, run `codex login --device-auth` and complete the displayed flow in an approved browser. Keep the authorization code and session out of logs and tickets. Use `codex login status` if advertised by the pinned binary. Store the session under the worker account's private home or an explicitly approved private Codex home. Keep auth storage out of repositories, mounted snapshots, validator sandboxes and caches. Verify the CLI can read that session with the exact child environment used by the worker before considering a sandbox run.
4. Install a dedicated service unit using the worker account, a private working directory, an explicit Node 22 PATH and `UMask=0077`. Use a root-managed secret store or a private runtime credential mount. Scope database access to worker RPCs, GitHub verification to read-only sandbox access, and asset and artifact access to designated private storage. Keep release credentials in the release service. Restrict egress to approved service endpoints and supervise the process with restart backoff. Leave `SITEFORGE_CODEX_CLOUD=off` until acceptance is complete.

## Live acceptance

Before enabling real generation, verify the pinned executable, authentication, Cloud invocation and captured normalized events under the intended service identity in an authorized sandbox. Confirm what the observed events and exit code prove about remote termination. Independently validate any proposed status, cancellation or resume operation. Wire a trusted project-to-sandbox/environment mapping and deploy private snapshot and authorized asset materialization into that sandbox. Verify active rights against the authoritative registry, including revocation. Approve branch protections and sandbox egress, and wire the separate credential-free validator and protected release trial. Confirm concurrent admission and lease recovery on a full staging Supabase stack. Agent Manager routes and production operations are separate from this worker.

### Dashboard integration with the durable mock

Build the app and run `SITEFORGE_CODEX_CLOUD=mock npm run demo`. Create a demo project, analyze it, generate project concepts, approve the content and asset manifest, then queue one Codex Cloud generation in Agent Manager. The local demo submits the first prepared concept with the approved snapshot to the existing PostgreSQL queue and drains it through the orchestration worker after the request. Its staff-scoped read projection returns persisted activity and fixture verification. Its database remains disposable. With the flag omitted, the dashboard retains the original UI fixture. Quick Generate remains available in the preview workflow.

The local mock evidence is withheld from release. A first real generation still requires a trusted project-to-sandbox mapping, a reviewed worker deployment and approved CLI session, an authorized snapshot and asset registry, validated provider launch and reconciliation behavior, GitHub permissions and provenance checks in the sandbox, and an independent validator bound to the exact commit and artifact. The staging submission path requires separate app and worker opt-ins. Publication remains withheld.
