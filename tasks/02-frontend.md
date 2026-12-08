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
