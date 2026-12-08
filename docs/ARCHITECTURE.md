# Architecture

Use a modular Next.js App Router application and a PostgreSQL source of truth. Routes parse and authorize requests, then call feature services. Feature services depend on the Zod contracts in src/contracts and inject adapters for jobs, models, rendering, and publishing. Use deterministic local doubles until provider access is approved. Mock auth is anonymous and supports explicit test injection through SessionReader.

Supabase Auth supplies verified user IDs through the server adapter. Persistent project membership and an explicit staff roster determine access. Call createSessionReader from cookie-writable route handlers or server actions. Wire session refresh and sign-in callbacks when implementing authenticated screens. A project creation command must verify staff roster membership and insert the project and initial staff membership atomically. Feature reads use user-scoped queries where available. Privileged writes use narrowly scoped server operations with explicit actor and project checks. The initial migration establishes staff read policies and denies client feature data and application writes until those operations are implemented.

PostgreSQL holds durable job state. The external worker claims by job kind, resolves referenced records, runs an adapter with a deadline, and persists its result under a valid lease. Web requests return immediately after durable enqueue. Workers and publishing processes use separate credentials and runtimes. Deployment artifacts contain static output only and live on a separate origin without application cookies or secrets.

Treat approved domain objects as the boundary between modules. Contracts use UUIDs, UTC timestamps, and versioned JSON where inputs may evolve. Avoid adding a paid queue or model SDK until an adapter requires it.

## Analysis, design, and rendering

Analysis v1 captures a business profile, evidence-backed findings and content sections, explicit unknowns, and asset provenance. Evidence references identify source URLs or manual fields. Crawled content remains untrusted even when an asset records documented permission.

Generate three concepts for a single analysis. The versioned design specification defines composition, typography, palette roles, ornaments, ordered section references, and mobile, tablet, and desktop layout. For the MVP use mobile below 768px, tablet from 768px to 1023px, and desktop from 1024px. Typography uses system font families and visual options use renderer-defined tokens. Assess actual design distinctness and accessibility in the rendered output.

A staff-authorized operation prepares an immutable approved-content snapshot containing business copy, sections and authorized assets. Reuse section IDs between analysis and approved copy so concepts reference stable sections. The worker resolves the concept and snapshot in the job's project and validates PreviewRendererInput before rendering. The renderer consumes approved plain text, design tokens, and allowlisted stored image bytes by key and digest. Check preview-specific asset permission during approval and again before publication. A source URL or provenance flag alone does not authorize rendering or network access. Build static output on the isolated preview origin.

## Generation providers

Quick Generate remains the in-process template generation workflow backed by the current external job runner. Codex Cloud is the primary advanced engine. Its experimental implementation uses a separate worker adapter with durable attempt, reconciliation and independent artifact validation boundaries. See [Codex Cloud generation](CODEX_CLOUD.md).
