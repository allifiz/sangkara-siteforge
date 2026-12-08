# Agent 04 — Design concepts and preview rendering

## Scope

Implement and document design concepts and preview rendering within the coordination boundaries.

## Allowed files

src/modules/design/, src/app/api/v1/design/. Use migration versions 20261208000400 through 20261208000499. Request edits to shared files through Agent 01.

## Dependencies

Analysis, ConceptGenerator, conceptSet, PreviewRenderer, and a ModelProvider double.

## Acceptance criteria

Generate three concepts with materially different structure, typography, and art direction. Render responsive, static artifacts with licensed assets and sanitized content.

## Testing requirements

Exercise deterministic fixtures, invalid model output, unsupported assets, and preview layouts at desktop and mobile widths. Follow the shared quality commands in README.md.

Generate three DesignSpecification v1 concepts for one analysis. Render with PreviewRendererInput, using approved section references and authorized asset snapshots. Cover broken references, narrow layouts and distinct rendered designs.

## Current priority · Quick Generate maintenance and thumbnails

Maintain the V1 template renderer, existing concept behavior and QA coverage. Address regressions and support safe raster derivatives from approved output for Agent 05. Preserve artifact identity and asset authorization for Agent 06's protected comparison UI. Retain the V2 contracts as a reference. Defer V2 components, job wiring and migrations.

Accept when the Quick Generate fixture and Chromium suites continue to pass and thumbnail fixtures use only approved output. Advanced website generation belongs to the Codex Cloud track.
