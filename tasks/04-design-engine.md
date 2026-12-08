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

## Sprint 2 · V2 composition and thumbnails

Own design fixtures, generator, renderer and derivative generation under src/modules/design/. Build the V2 capabilities described in docs/DESIGN_V2.md behind a versioned boundary. Use industry-specific section treatments, authorized typography, purposeful image placement, explicit CTA and ornament slots, and distinct secondary imagery when approved copy allows it. Produce safe raster derivatives from approved renderer output and hand their artifact identity to Agent 05. Keep V1 jobs and fixtures working.

V2 components, deterministic fixtures and derivatives can start now. Protected delivery depends on Agent 05, and database rollout requires an additive migration agreed with Agent 01. Accept with three distinct concepts per supported industry, mobile/tablet/desktop evidence, keyboard and contrast checks, no duplicate hero asset used for filler, safe fallback for missing assets or fonts, and no thumbnail from unapproved inputs. Preserve the design unit and Chromium regression suites.
