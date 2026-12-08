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

## Sprint 2 · Protected delivery and authoritative rights

Own the integration module and publishing routes. Use the additive Sprint 2 migration range in docs/AGENT_COORDINATION.md. Implement the server-side delivery and rights contracts in docs/PREVIEW_ACCESS.md with private artifact storage, a verified viewer session, project-bound access, release and asset revocation, and noncacheable thumbnail reads. Keep the simulated adapter available. Verify digests and bytes for HTML and derivatives and use stable operation IDs. Coordinate with Agent 04 for the renderer artifact and Agent 06 for preview and thumbnail projection.

Start adapter, authorization, and SQL fixture work immediately. Real protected hosting, persistent storage and sandbox credentials are infrastructure dependencies. Replace the temporary deployed preview-enable guard in coordination with Agent 01 once the protected origin is ready. Before live release, prove copied direct links, cached URLs, preexisting viewer sessions and embedded-asset derivatives become unavailable after revocation, and unauthorized media has no public URL. Verify CSP, no-store, credentials and log redaction. Preserve queue retry, idempotency, atomic completion, and provider suites.

## Codex Cloud · Durable worker and verification

Implement GenerationStore, worker admission and reconciliation, trusted sandbox mapping, approved snapshot materialization, GitHub commit and ancestry verification, and handoff to the independent validator. Preserve the CLI version pin, explicit argv, output bounds and allowlisted environment. Start with the mock and fixture executables. Test transactional concurrency, crash and lease loss, duplicate submissions, pin mismatch, cancellation ambiguity, and GitHub ref movement. Leave live execution disconnected until the sandbox worker and credential isolation are approved. Validate remote cancellation, resume and event compatibility separately before relying on them.

Prioritize Codex Cloud as the advanced engine. Reuse the existing queue and leases, GitHub integration, protected release and asset authorization. Coordinate any strictly additive storage changes through Agent 01. Keep live publication disabled until independent verification passes.
