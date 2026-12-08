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
