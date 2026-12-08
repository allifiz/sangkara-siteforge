# API contract

Use JSON under /api/v1. Responses use { data } or { error: { code, message, requestId } }. Statuses map to INVALID_INPUT (400), UNAUTHENTICATED (401), FORBIDDEN (403), NOT_FOUND (404, including inaccessible project IDs), CONFLICT (409), and INTERNAL (500). Return bounded errors with no upstream response or secret data. UTC timestamps use ISO 8601. Authenticated mutations require same-origin checks with cookie sessions.

| Method and path                                         | Request                                             | Success                                                                                  | Owner           |
| ------------------------------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------- | --------------- |
| GET /api/v1/health                                      | None                                                | 200 with data.status equal to ok                                                         | 01, implemented |
| GET /api/v1/projects                                    | Optional opaque cursor                              | 200 with items of ProjectSummary and nextCursor                                          | 02              |
| POST /api/v1/projects                                   | CreateProject                                       | 201 with ProjectSummary                                                                  | 02              |
| GET /api/v1/projects/{id}                               | Project UUID                                        | 200 with ProjectSummary                                                                  | 02              |
| POST /api/v1/analysis/{id}                              | Project UUID, Idempotency-Key header                | 202 with jobId                                                                           | 03              |
| POST /api/v1/design/{id}                                | Project UUID and analysisId, Idempotency-Key header | 202 with jobId                                                                           | 04              |
| POST /api/v1/publishing/{id}                            | Project UUID and previewId, Idempotency-Key header  | 202 with jobId                                                                           | 05              |
| GET /api/v1/jobs/{id}                                   | Job UUID                                            | 200 with id and state                                                                    | 02              |
| GET /api/v1/portal/{id}                                 | Project UUID                                        | 200 with released concepts, preview URLs, selection, and latest sent or decided proposal | 06              |
| PUT /api/v1/portal/{id}/selection                       | conceptId                                           | 200 with conceptId                                                                       | 06              |
| POST /api/v1/portal/{id}/revisions                      | feedback schema                                     | 201 with revisionId                                                                      | 06              |
| PUT /api/v1/portal/{id}/proposals/{proposalId}/decision | proposalDecision schema                             | 200 with proposalId and state                                                            | 06              |

The project and portal endpoints require verified membership and feature-level access. Job status queries return safe job fields to authorized staff.

## Job execution

EnqueueJob is version 1. JobQueue adapters validate input and deduplicate within (projectId, idempotencyKey). A repeat with identical kind and payload returns the original ID. A repeat with different input yields a conflict. Combine enqueue with any triggering state transition in one database transaction. Bound idempotency keys to 200 characters.

Claim ready work atomically using row locks with SKIP LOCKED. Increment attempts at claim and issue a fresh opaque token and expiry. Renew and fail use the same lease ownership checks as completion. Expired leases retry with bounded backoff or fail at the attempt limit. All referenced IDs resolve within the job's project and errors use safe codes.

### Atomic completion

The worker passes a validated JobResult to `JobQueue.complete(lease, result)`. The adapter validates the result against the stored job kind, project and payload. The stored job determines which rows can change.

| Job kind          | Result written in the completion transaction                                                                 |
| ----------------- | ------------------------------------------------------------------------------------------------------------ |
| analyze           | Insert Analysis for the queued sourceVersion after checking the current project source version under lock.   |
| generate_concepts | Insert all three concepts as positions 1–3 for the queued analysisId.                                        |
| render_preview    | Insert one preview artifact for the queued conceptId and approvedContentId with its storage key and SHA-256. |
| publish_preview   | Set the deployment ID and URL together on the queued previewId.                                              |

Use one PostgreSQL transaction or a single transaction-backed RPC. Lock the job row first, then check the running state, token, and expiry using the database clock. Validate references and persist the result. Update the job to succeeded and clear the lease with a final state, token, and expiry predicate evaluated with `clock_timestamp()`. If the final predicate misses, roll back the domain writes and return `lease_lost`. Return `committed` only after the transaction commits. Result mismatches, constraint failures and storage errors raise an error and roll back both writes. Use the documented unique keys to deduplicate identical results and surface incompatible results as conflicts. For an uncertain commit outcome, reload durable job state before taking another action.

Perform network and filesystem work outside the database transaction. Use stable operation identifiers derived from the artifact or preview identity and reconcile external side effects after timeouts. Delivery is at least once, and a lost lease prevents committing new database state. Agent 05 implements transaction and lease handling. Agents 03 and 04 own their worker handlers and return typed results to the completion boundary.

## Implemented MVP endpoints

The staff dashboard also reads `GET /api/v1/projects/{id}/jobs`. Project creation returns the created project summary and job creation returns `jobId` with HTTP 202. Staff use `GET /api/v1/projects/{id}/workflow` to retrieve the current analysis, concepts, approved snapshot IDs, and preview status. `POST` at the same path accepts `conceptId`, `approvedContentId`, and an Idempotency-Key to enqueue rendering. The worker input RPC is service-only and resolves all requested records inside the project.

Portal actions under `/api/v1/portal/{id}` include these endpoints:

| Method | Suffix                                | Purpose                                                        |
| ------ | ------------------------------------- | -------------------------------------------------------------- |
| POST   | /approved-content                     | Create an immutable approved snapshot with permissionsVerified |
| PUT    | /previews/release or /previews/revoke | Update release state for previewId                             |
| GET    | /previews/{conceptId}                 | Open a released, authorized preview                            |
| POST   | /proposals                            | Create a draft with a proposal body                            |
| PUT    | /proposals/{proposalId}               | Edit a draft using expectedVersion                             |
| PUT    | /proposals/{proposalId}/send          | Send the draft using expectedVersion                           |
| PUT    | /revisions/resolve                    | Resolve a revision with revisionId                             |

Portal POST commands require an Idempotency-Key. Review access is checked again when opening a preview. In the local demo the protected endpoint serves sandboxed HTML. Outside the demo, only a separately configured and verified protected preview origin can be released.
