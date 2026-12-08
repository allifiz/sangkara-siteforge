# Agent 02 — Dashboard and project management

## Scope

Implement and document dashboard and project management within the coordination boundaries.

## Allowed files

src/modules/dashboard/, src/app/(staff)/, src/app/api/v1/projects/, src/app/api/v1/jobs/. Use migration versions 20261208000200 through 20261208000299. Request edits to shared files through Agent 01.

## Dependencies

ProjectSummary, CreateProject, SessionReader, project membership, and a mock job reader.

## Acceptance criteria

Staff can create and view projects from either intake path and see job status. Create project and membership atomically. Reject unauthorized and cross-project actions.

## Testing requirements

Unit test validation and role guards. Cover manual and website intake, empty and failed states, and mobile navigation. Follow the shared quality commands in README.md.

Use the shared job status read contract and display safe state only. Route shared package requests through Agent 01.

## Sprint 2 · Dashboard progress and staff session

Scope QA-01, staff authentication and the dashboard visual findings. Update job activity after every accepted enqueue and track active jobs without duplicate polling. Replace the raw approval JSON editing surface with structured copy and asset controls, including an aligned rights attestation checkbox. Preserve server-side validation and rights checks.

Own the existing dashboard module and staff routes. Coordinate session primitives with Agent 01 and the approval shape with Agent 06. Fixture UI and progress work can start immediately. Staff callback, refresh, logout and cookie verification require the real Supabase sandbox and proxy from docs/SUPABASE_AUTH.md.

Accept when job activity shows the latest completed or active job without a manual refresh, structured approval accepts only valid content, and the attestation control is keyboard usable across 320, 768 and 1440 px. Preserve empty and retry states. Run the dashboard and integrated browser suites and hand QA-01 to Agent 07 to remove the expected-failure annotation after verification.

## Codex Cloud · Agent Manager

Build a staff-only dashboard projection against mock generation tasks using docs/CODEX_CLOUD.md. Represent queued, active, reconciling, validating, terminal and cancellation-requested states. Show safe activity, attempt history, verified branch references, independent testing results and revision lineage. Keep Quick Generate available. Use cursor polling and preserve tenant authorization. Start without credentials or cloud tasks. Accept when tenant isolation, reconnect behavior, accessible activity updates and revision flows pass fixture browser tests. Do not display thread IDs, raw output or unverified refs.

Present Codex Cloud as the primary advanced engine in Agent Manager. Keep Quick Generate available as the fast template workflow. Keep publication controls disabled until independent verification and staging acceptance pass.
