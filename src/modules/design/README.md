# Design engine

The generator turns one Analysis v1 into a validated three-concept set. The model orders section IDs and sees only IDs, section kinds, and a normalized industry. The engine assigns composition, layout, typography, responsive behavior, ornaments, palette, and stable concept IDs. A malformed plan, duplicate ID, omitted section, or foreign reference fails generation. An analysis with no sections needs more evidence-backed content before generation.

| Direction | Opening and page structure                                                                          | Responsive behavior                                                             |
| --------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Editorial | Centered serif title, diamond ornament, wide image, ruled sections and a narrow reading column      | The title stays centered and gallery columns increase at tablet                 |
| Studio    | Split copy and artwork, heavy geometric typography, framed service panels and a service-first order | The opening stacks on mobile and expands to two columns at tablet               |
| Immersive | Full-width artwork, overlapping accent panel, and alternating media bands                           | The copy and image stack on mobile. Navigation remains collapsed through tablet |

Hospitality, catering, wedding organizers, travel, laundry, and education have industry-specific palettes and art direction. The local model leads with services where practical, such as laundry and education. Wedding editorial uses a narrow invitation-like measure. Laundry uses tighter section spacing. Unknown industries use a general direction set.

## Fixture gallery

Run from the repository root on Node.js 22.

```sh
SITEFORGE_DESIGN_DEMO_DIR=/tmp/siteforge-design npm test -- src/modules/design/design.test.ts
python3 -m http.server 4173 --bind 127.0.0.1 --directory /tmp/siteforge-design
```

Open the gallery at http://127.0.0.1:4173/ on the machine running the server. It contains all 18 static HTML pages. Each demo is fictional. The six original PNG illustrations in `fixtures/` were created for this feature and are dedicated to the public domain under CC0-1.0, including use in SiteForge previews. Approved fixture copy and asset manifests live in `fixtures.ts`.

To exercise the rendered pages with Chromium, run:

```sh
SITEFORGE_DESIGN_BROWSER=1 PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium npm test
```

Omit the executable override when Playwright-managed Chromium is installed.

## Integration

- `POST /api/v1/design/{id}` accepts `analysisId` and an `Idempotency-Key`. It uses the verified cookie session and same-origin request check. Migration `20261208000400` checks staff roster, project membership, and analysis scope inside the enqueue transaction. Idempotency is scoped to the project and shared queue. Mock mode has anonymous sessions.
- The external runner injects project-scoped loaders, a `ConceptGenerator`, and a `PreviewRenderer` into `createDesignJobHandler`. The handler returns a typed result for lease-fenced completion. The shared queue owner wires claim, completion, and retry handling. Use the provided deterministic model until a provider has been approved.
- `createPreviewRenderer` accepts `PreviewRendererInput` and an injected asset and artifact store. The approval operation owns verification of the underlying rights and creates the immutable snapshot. The renderer loads only referenced assets by project and storage key, checks SHA-256, raster signature, and size, and escapes all approved text. Storage adapters should bound reads before buffering and serve prevalidated raster images. The renderer emits one CSP-protected, script-free HTML document with embedded images. Publishing should set an isolated origin and a restrictive HTTP CSP including `frame-ancestors`, plus its access and expiry controls.
- Images are limited to 5 MiB each and 20 MiB total across unique referenced assets. The artifact key incorporates the project, concept, approved snapshot, and HTML digest. Storage must support idempotent writes at that key.

## DesignSpecification v1 limitations for Agent 01

- The contract exposes three hero shapes and three section layouts. Art direction is descriptive text. There are no typed controls for image crop or focal point, media span, editorial alignment, section backgrounds, meaningful CTA placement, or ornament position. Layout tokens and scoped style roles would allow finer visual composition while keeping the renderer deterministic.
- Sections contain a heading, plain text, and image IDs, with one business-level offerings list. Structured menu items, programs, itineraries, FAQs, contact links, and booking actions need approved fields before they can have purpose-built components.
- The renderer uses the first ordered section as the opening. The hero token defines its arrangement. Later section layout tokens apply to panels. V1 has no explicit hero content slot or per-breakpoint section placement. It also has no language or text direction metadata. The fixture interface is English.
- Typography is limited to system font families, numeric weights, and sizes. Custom brand fonts would require authorized font snapshots and a typed typography policy.
