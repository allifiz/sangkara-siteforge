# Design Engine V2

src/contracts/design-v2.ts defines a separate versioned brief. Existing V1 persisted data, jobs, the renderer, and fixtures keep their current contract. The contracts remain available as a design reference. V2 implementation, job wiring and persistence are deferred. Agent 04 maintains Quick Generate and supports authorized thumbnails through the existing preview boundary.

V2 separates approved business content from presentation. Use structured rooms, menus, programs, services, itinerary steps, package cards, galleries, FAQs and contact sections where they fit the industry. Layouts choose a registered component, responsive placement, surface, explicit CTA slot, ornament slot, and media purpose, crop and focal point. CTAs point to rendered approved sections or contact information. This keeps appointment and payment flows out of the staging milestone. Use intentional secondary imagery with separate approved assets when available.

Typography uses named system fallbacks or locally hosted, licensed WOFF2 files referenced by asset ID and digest. Before the renderer uses any image or font, resolve it in the approved snapshot and check the current project-scoped authorization. If a custom font is unavailable, render the approved system fallback in a new authorized artifact. Revoked assets invalidate existing releases and their derivatives. Use renderer-controlled layout tokens and escaped copy. Raw CSS, HTML, scripts, and remote font loading are outside this contract.

If V2 is revisited, retain responsive, accessibility and content-rights checks. V1 continues to support the staging fixture workflow.
