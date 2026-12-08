# Agent 06 — Client review, revisions, and proposals

## Scope

Implement and document client review, revisions, and proposals within the coordination boundaries.

## Allowed files

src/modules/portal/, src/app/(client)/, src/app/api/v1/portal/. Use migration versions 20261208000600 through 20261208000699. Request edits to shared files through Agent 01.

## Dependencies

Concept, feedback, proposalDecision, verified sessions, project membership, and released preview fixtures.

## Acceptance criteria

Invited users see only released concepts and their own project. Record selections and revisions. Staff send versioned proposals. Record decisions atomically and reject stale versions.

## Testing requirements

Cover cross-project denial, unreleased previews and drafts, stale decisions, repeated requests, and mobile review. Follow the shared quality commands in README.md.

Consume released preview metadata through the portal projection. Maintain staff approval of preview content and the authorized asset manifest through a scoped command, and keep snapshots and permission records out of client responses.
