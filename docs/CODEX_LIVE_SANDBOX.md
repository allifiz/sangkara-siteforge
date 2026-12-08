# Controlled Codex Cloud sandbox

This path only runs with two explicit opt-ins. The staging application accepts requests for one configured project from a verified staff member. A separately configured VPS worker drains the existing durable queue. The dashboard selects the first prepared concept and requires an approved snapshot. Processing creates a private context ref, launches the pinned CLI, verifies the assigned output ref and ancestry, then reads exact Git blobs from the immutable commit for independent static and Chromium checks. The final artifact is private and its delivery remains withheld.

## Configuration reference

Use the same isolated staging database and assignment on the app and worker. Keep the loopback mock database separate. Use synthetic business content for the first run.

| Variable                             | App | VPS      | Value                                                                              |
| ------------------------------------ | --- | -------- | ---------------------------------------------------------------------------------- |
| SITEFORGE_DEPLOYMENT                 | Yes | Yes      | staging                                                                            |
| SITEFORGE_MODE                       | Yes | Yes      | supabase                                                                           |
| SUPABASE_URL                         | Yes | Yes      | Canonical HTTPS sandbox Supabase origin                                            |
| SUPABASE_PUBLISHABLE_KEY             | Yes | Yes      | Sandbox publishable key                                                            |
| PORTAL_APP_ORIGIN                    | Yes | Yes      | Canonical HTTPS staging app origin                                                 |
| PORTAL_DECISIONS_ENABLED             | Yes | Yes      | false                                                                              |
| PORTAL_PREVIEW_ACCESS_READY          | Yes | Yes      | false                                                                              |
| SITEFORGE_CODEX_SANDBOX_PROJECT_ID   | Yes | Yes      | Approved SiteForge project UUID                                                    |
| SITEFORGE_CODEX_SANDBOX_REPOSITORY   | Yes | Yes      | Dedicated private owner/repo, separate from the application repository             |
| SITEFORGE_CODEX_SANDBOX_BASE_COMMIT  | Yes | Yes      | Reviewed lowercase 40-hex commit on the sandbox repository                         |
| SITEFORGE_CODEX_SANDBOX_SOURCE_ROOT  | Yes | Yes      | Output directory relative to repository root, for example website                  |
| SITEFORGE_QUEUE_SERVICE_KEY          | Yes | —        | Staging app server credential for service-only queue RPCs                          |
| PORTAL_SUPABASE_SECRET_KEY           | Yes | —        | Staging app server credential for the existing approval command                    |
| SITEFORGE_CODEX_DASHBOARD_ENABLED    | Yes | —        | false by default. Set true for the controlled trial                                |
| SITEFORGE_CODEX_CLOUD                | —   | Yes      | off by default. Set cli for the controlled trial                                   |
| SITEFORGE_CODEX_LIVE_SANDBOX         | —   | Yes      | false by default. Set true for the controlled trial                                |
| SITEFORGE_CODEX_DATABASE_KEY         | —   | Yes      | Sandbox worker credential for the service-only generation RPCs                     |
| SITEFORGE_CODEX_EXECUTABLE           | —   | Yes      | /opt/siteforge-codex/0.176.0-alpha.39/node_modules/.bin/codex                      |
| SITEFORGE_CODEX_VERSION              | —   | Yes      | 0.176.0-alpha.39                                                                   |
| SITEFORGE_CODEX_ENVIRONMENT          | —   | Yes      | Verified saved Codex environment ID mounting only the dedicated private repository |
| SITEFORGE_CODEX_WORK_DIRECTORY       | —   | Yes      | /var/lib/siteforge-generation                                                      |
| SITEFORGE_CODEX_TIMEOUT_MS           | —   | Optional | 1800000 default. Set an approved local observation deadline                        |
| SITEFORGE_CODEX_GLOBAL_LIMIT         | —   | Optional | 1 for the first trial                                                              |
| SITEFORGE_CODEX_PROJECT_LIMIT        | —   | Optional | 1 for the first trial                                                              |
| SITEFORGE_CODEX_GITHUB_READ_TOKEN    | —   | Yes      | Separate read-only token scoped to the sandbox repository                          |
| SITEFORGE_CODEX_GITHUB_CONTEXT_TOKEN | —   | Yes      | Context writer token scoped to the same repository                                 |
| SITEFORGE_CODEX_ASSET_REGISTRY       | —   | Yes      | /var/lib/siteforge-generation/registry/authorizations.json                         |
| SITEFORGE_CODEX_ASSET_DIRECTORY      | —   | Yes      | /var/lib/siteforge-generation/input                                                |
| SITEFORGE_CODEX_ARTIFACT_DIRECTORY   | —   | Yes      | /var/lib/siteforge-generation/artifacts                                            |
| SITEFORGE_CODEX_CHROMIUM             | —   | Yes      | Absolute path to an approved ARM64 Chromium executable with its OS sandbox working |

Leave demo/fixture flags unset and exclude worker settings and credentials from the web app. Never prefix credentials with NEXT_PUBLIC_. Store worker values in root-owned `/etc/siteforge-generation/worker.env` with mode 0600. The CLI subprocess receives a fixed minimal PATH and no worker secrets. Its existing login must resolve from the unprivileged service account under the exact service policy.

The registry is an operator-controlled JSON array of records matching `assetAuthorization` in src/contracts/preview-access.ts. Keep it and input bytes read-only to the worker. Use `[]` for the first asset-free trial. Asset keys must resolve inside `input/assets/<project-id>/` and match the approved snapshot digest and permission reference. Update revocations atomically and recheck them before further use. Context refs contain approved material and are private. Preserve them during reconciliation. Apply the approved sandbox retention policy to refs and private artifacts after reaching a terminal state.

## Install on the existing VPS

Run these commands only after the release owner approves the reviewed sandbox commit. The Azure account, CLI and OS packages are prerequisites on the existing VPS.

```sh
# Substitute the reviewed full SHA. Use the approved internal GitHub checkout credentials.
REVIEWED_SITEFORGE_SHA='REPLACE_WITH_REVIEWED_FULL_SHA'
sudo install -d -m 0755 /opt/siteforge-generation
sudo install -d -m 0755 -o siteforge-generation -g siteforge-generation /opt/siteforge-generation/app
sudo -u siteforge-generation git clone https://github.com/allifiz/sangkara-siteforge.git /opt/siteforge-generation/app
sudo -u siteforge-generation git -C /opt/siteforge-generation/app checkout --detach "$REVIEWED_SITEFORGE_SHA"
cd /opt/siteforge-generation/app
sudo -u siteforge-generation /usr/bin/env PATH=/usr/local/bin:/usr/bin:/bin npm ci
sudo chown -R root:root /opt/siteforge-generation/app
sudo install -d -m 0700 -o siteforge-generation -g siteforge-generation /var/lib/siteforge-generation/artifacts
sudo install -d -m 0750 -o root -g siteforge-generation /var/lib/siteforge-generation/input /var/lib/siteforge-generation/registry
# For a fresh asset-free sandbox only, install an empty registry.
printf '[]\n' | sudo install -m 0640 -o root -g siteforge-generation /dev/stdin /var/lib/siteforge-generation/registry/authorizations.json
sudo install -d -m 0700 /etc/siteforge-generation
# Create worker.env using the approved secret store and set both worker switches off.
sudo chmod 0600 /etc/siteforge-generation/worker.env
sudo install -m 0644 ops/systemd/siteforge-generation.service /etc/systemd/system/siteforge-generation.service
sudo systemctl daemon-reload
sudo systemd-analyze verify /etc/systemd/system/siteforge-generation.service
sudo -u siteforge-generation /usr/bin/env -i PATH=/usr/local/bin:/usr/bin:/bin /opt/siteforge-codex/0.176.0-alpha.39/node_modules/.bin/codex --version
```

Confirm the fixed PATH resolves Node 22.23.5 and npm 10.9.9 on the VPS. Preserve the service account's existing private login directory. If its refresh needs write access outside /var/lib/siteforge-generation, grant the exact approved login directory to the unit after reviewing its ownership and permissions. If systemd hardening, ARM64 Chromium or the account login cannot pass the preflight, stop and resolve the environment. The validator requires Chromium's sandbox. Keep the unit stopped while the worker is off because off mode exits immediately. The following offline command checks the production validator against fixture GitHub responses using a local sandboxed browser.

```sh
PLAYWRIGHT_CHROMIUM_EXECUTABLE=/absolute/path/to/arm64/chromium \
  npm exec -- vitest run src/modules/integrations/codex-cloud/sandbox.test.ts
```

## First controlled generation

1. Apply the existing migrations to the staging sandbox and verify staff authentication, origin checks, project membership, queue RPC grants and revocation tests. Keep the dashboard and worker opt-ins off. Ensure the dedicated repository contains no credentials, workflows, deployments, or other sensitive material. Verify GitHub rules allow the operator context writer to create context refs, constrain the Codex actor's writes to the assigned output namespace, and protect the base, default branch and context refs from mutation. Confirm the saved environment mounts the reviewed repository and can fetch an approved context ref by its exact commit. Use a disposable project and harmless data.
2. On the VPS verify the unit's restricted service environment, CLI session access, output permissions, Chromium sandbox and memory headroom. Verify egress and distinct credential scopes. Do not start a launch while previous attempts are unresolved. Keep both concurrency limits at one.
3. Set SITEFORGE_CODEX_CLOUD=cli and SITEFORGE_CODEX_LIVE_SANDBOX=true in the VPS secret store. Start the worker with `sudo systemctl start siteforge-generation`. Inspect status and safe logs with `sudo systemctl status siteforge-generation` and `sudo journalctl -u siteforge-generation --since -10m`. Configure SITEFORGE_CODEX_DASHBOARD_ENABLED=true on the reviewed staging app with the identical project mapping.
4. Sign in as authorized staff, analyze the test brief, generate project concepts, approve one snapshot, and submit one Codex Cloud request. Record task ID, approved snapshot, assigned branch and timestamps. Require persisted activity and verified output SHA. Confirm the private artifact digest, sandbox validation checks and withheld delivery. Confirm the application repository and protected refs were untouched.
5. If the task is reconciling, disable new dashboard admissions and inspect the private attempt through authorized operator tooling. Do not resubmit, clear the lease reservation, or infer remote termination from a local service stop. Leave remote cancellation and resume disconnected until verified. After the trial, disable dashboard admission, stop the worker with `sudo systemctl stop siteforge-generation`, and restore the worker switches to off. This does not cancel a remote run.

Exact remaining gates are approval of the staged commit and staging authorization checks, matching project/repository/base/Codex-environment configuration, usable scoped credentials and branch protections, successful immutable context fetch from the mounted Cloud repository, a sandboxed Chromium preflight under the systemd identity and VPS limits, and independent review of the first exact SHA and artifact. The app remains fail-closed for live submission until its opt-in. Publication and real provider cancellation/resume remain unavailable.
