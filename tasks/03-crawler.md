# Agent 03 — Website analysis

## Scope

Implement and document website analysis within the coordination boundaries.

## Allowed files

src/modules/crawler/, src/app/api/v1/analysis/. Use migration versions 20261208000300 through 20261208000399. Request edits to shared files through Agent 01.

## Dependencies

SiteAnalyzer, Analysis, EnqueueJob, source versioning, and a stubbed JobQueue.

## Acceptance criteria

Analyze fixture websites and manual briefs. Preserve bounded evidence and unknowns. Reject disallowed destinations and redirects before connecting. Record only safe errors.

## Testing requirements

Use offline fixtures and stubbed DNS and transport. Test limits, destination rejection, redirect validation, and output schema. Follow the shared quality commands in README.md.

Return Analysis v1 with business facts, ordered content, source evidence, unknowns and asset provenance. Keep proposed assets separate from rendering authorization. Return the result to JobQueue.complete through the worker adapter.

## Sprint 2 · Deployed egress

Own crawler modules and analysis routes. Preserve current scheme, destination, redirect, DNS pinning, TLS, timeout and size protections. Prepare a controlled outbound-policy verification plan now. Independently verify the actual sandbox worker's boundary when the isolated network is available. Use only controlled, authorized destinations and log safe outcomes without retaining unnecessary crawled content.

Accept when a sandbox website intake completes using allowed egress and policies deny internal and metadata destinations at the network boundary independently of application checks. Preserve the offline crawler suite and add fixture coverage for any extraction changes. Coordinate V2 structured evidence mappings with Agent 04 without changing shared schemas independently.

Provide evidence-backed approved input to both generation paths through the existing analysis and content snapshot contracts. Keep raw crawled instructions outside Codex Cloud launch prompts.
