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

## Sprint 2 · Client sessions, replay and comparison

Own portal modules and client routes. Use the additive Sprint 2 migration range in docs/AGENT_COORDINATION.md for QA-02 and invitation or release changes. Return proposalId, state and version consistently on first decisions and authorized same-actor replays. Check equivalent send replay behavior and keep live proposal decisions disabled. Implement sandbox invite and session flow per docs/SUPABASE_AUTH.md. Replace identical covers with authorized thumbnails and a composition/palette fallback per docs/PREVIEW_ACCESS.md.

Replay, portal comparison and fixture invitation work can start now. Live invite, refresh, logout and proxy cookie checks require the Supabase sandbox. End-to-end release and revocation require Agent 05's protected origin. Accept with response parity, cross-project denial, expired and replayed invite denial, mobile comparison, and no document, media or thumbnail access after revocation. Preserve the portal and SQL regressions. Coordinate removal of the QA-02 expected-failure annotation with Agent 07 after the fix passes.

Use the same protected preview, revocation and thumbnail contracts for both generation paths. Keep live publication disabled pending independent verification and keep production proposal decisions disabled.
