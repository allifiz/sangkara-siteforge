# Agent 05 — Provider and job adapters

## Scope

Implement and document provider and job adapters within the coordination boundaries.

## Allowed files

src/modules/integrations/, src/app/api/v1/publishing/. Use migration versions 20261208000500 through 20261208000599. Request edits to shared files through Agent 01.

## Dependencies

ModelProvider, LeadSource, PreviewPublisher, PreviewArtifact, and JobQueue. Develop against fixture responses.

## Acceptance criteria

Provide OpenAI-compatible 9Router, GitHub, Vercel, and LeadFlow adapters with deterministic mock modes. Implement fenced durable job transitions and idempotent publishing. Keep secrets server-side and preview deployment isolated.

## Testing requirements

Test timeouts, retry and deduplication, expired leases, partial publication recovery, and provider response validation using local mocks. Follow the shared quality commands in README.md.

Implement JobQueue.complete as a single lease-fenced transaction that persists the typed result and terminal state. Test stale tokens, expiry during completion, and rollback after a persistence error. Reconcile external side effects with stable operation identifiers.
