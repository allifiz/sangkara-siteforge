# Client portal

Run the app in mock mode and open `/portal/demo` for a sample client journey. Demo changes live in browser memory and reset on navigation away or reload. Live project links use `/portal/{projectId}`. The portal API always requires a verified session, including in mock mode.

## Live configuration

Apply the portal migration after the foundation migration. Use the foundation's Supabase settings and configure these server-only variables.

| Variable                      | Behavior                                                                                                                                                                    |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORTAL_SUPABASE_SECRET_KEY`  | Server secret or service-role credential. Only the server uses it to invoke the scoped RPC.                                                                                 |
| `PORTAL_APP_ORIGIN`           | Canonical application origin for mutation checks and invitation redirects. Set this explicitly behind a proxy.                                                              |
| `PORTAL_PREVIEW_ORIGIN`       | Exact HTTPS origin of the protected preview service. Use an origin isolated from application cookies.                                                                       |
| `PORTAL_PREVIEW_ACCESS_READY` | Defaults to off. Enable only after verifying that the preview service enforces project membership and release state on every direct artifact request, including asset URLs. |
| `PORTAL_RELEASE_HOURS`        | Duration from release, an integer from 1 to 720. Defaults to 168 hours.                                                                                                     |
| `PORTAL_DECISIONS_ENABLED`    | Defaults to off. When enabled, project client members can decide the latest sent proposal. Confirm authority and legal effect before enabling.                              |

A project-scoped portal preview link rechecks membership, verified staff approval, publication, release, origin, and expiry before issuing a non-cacheable redirect. After redirect, the preview provider must enforce those access guarantees for direct navigation and copied URLs. The provider access, revocation, and isolated storage integration must be verified before enabling live releases. Public or shared-secret deployments alone are insufficient. Staff should revoke a release immediately after withdrawing approval for its copy or any asset. A replacement publication requires its own release.

The invitation callback at `/api/v1/portal/session?project={uuid}&token_hash={token}` verifies a Supabase invite token. It establishes the session and redirects to the fixed portal path. Invitation provisioning, delivery, returning-user sign-in, identity policy, and role assignment remain onboarding dependencies. Provision the Supabase account and add a project membership through the authorized staff workflow. Keep invite links and token hashes out of logs.

Staff approve a snapshot using the shared ApprovedPreviewContent JSON schema. They attest preview-specific permission for every referenced asset. The immutable snapshot is handed to the render/publish pipeline by ID. Rendering, artifact policy enforcement, publishing, and upstream permission rechecks are integration dependencies. The release command only exposes published artifacts linked to approved snapshots. No snapshots, asset manifest, permission reference, storage key, or unreleased preview metadata enter the client projection.

## Portal commands

Use the shared JSON envelope and send the caller's origin on mutations. POST commands require a stable `Idempotency-Key` for retries. Reusing a key for a different payload yields a conflict. Successful mutations write an audit record in the same transaction. The service-only database function rechecks project membership and roster on every call.

| Method and suffix under `/api/v1/portal/{projectId}` | JSON or result                                                                                                                                                  |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET                                                  | Released concepts, selection, visible revisions, and latest sent/decided proposal. Staff also receive project release and proposal management metadata.         |
| GET `/previews/{conceptId}`                          | Redirects to the current protected release if the caller can access it.                                                                                         |
| PUT `/selection`                                     | `{ conceptId }`                                                                                                                                                 |
| POST `/revisions`                                    | Shared feedback schema.                                                                                                                                         |
| PUT `/revisions/resolve`                             | Staff use `{ revisionId }`.                                                                                                                                     |
| POST `/proposals`                                    | Staff use `{ body: { title, scope, investment, timeline } }`.                                                                                                   |
| PUT `/proposals/{proposalId}`                        | Staff use `{ expectedVersion, body }` to edit a draft and advance its version.                                                                                  |
| PUT `/proposals/{proposalId}/send`                   | Staff use `{ expectedVersion }`. Sending publishes the proposal to the portal. Email delivery is a separate integration.                                        |
| PUT `/proposals/{proposalId}/decision`               | Shared proposal decision schema. The latest sent version is checked under the same lock as the write. A same-actor repeat of the same current decision is safe. |
| POST `/approved-content`                             | Staff use `{ content, permissionsVerified: true }`.                                                                                                             |
| PUT `/previews/release` or `/previews/revoke`        | Staff use `{ previewId }`.                                                                                                                                      |

Proposal copies stay immutable after sending. Staff can create a newer draft while clients review the last sent version. Sending the newer version supersedes the prior version for decisions. Turning on decisions records an in-portal approval or decline with the verified actor and timestamp. Retention and formal signature requirements are product decisions.

## Feature verification

After the shared build, run the mobile review and API boundary checks with:

```sh
PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium npx playwright test --config src/modules/portal/verification/playwright.config.ts
```

Apply the foundation and portal migrations to a disposable database, then run:

```sh
psql -v ON_ERROR_STOP=1 -f src/modules/portal/verification/portal.sql
```

The SQL suite rolls back its fixtures. It covers two projects, staff and client roles, unrostered and anonymous actors, hidden and expired previews, private approval data, draft isolation, revisions, replay safety, and versioned decisions.
