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

The planned endpoints require verified membership and feature-level access. Agent 06 defines the release projection and staff proposal management beneath its route prefix. Consumers can work against the shared types and fixture responses while route schemas mature. The job status endpoint uses a scoped server query and returns only client-safe job fields to authorized staff.

## Job execution

EnqueueJob is version 1. JobQueue adapters validate input and deduplicate within (projectId, idempotencyKey). A repeat with identical kind and payload returns the original ID. A repeat with different input yields a conflict. Combine enqueue with any triggering state transition in one database transaction. Bound idempotency keys to 200 characters.

Claim ready work atomically using row locks with SKIP LOCKED. Increment attempts at claim and issue a fresh opaque token and expiry. Renew and terminal transitions compare the token, running state, and unexpired lease. Expired leases retry with bounded backoff or fail when the attempt limit is reached. Persist domain results and mark success in the same fenced transaction. Use stable external operation identifiers and reconcile after timeouts. Delivery is at least once. Workers propagate AbortSignal, resolve all referenced IDs within the job's project, and record only safe failure codes. JobQueue defines the protocol. Its storage adapter is a follow-up.
