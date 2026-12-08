# Website analysis

Agent 03 implements the Analysis v1 worker adapter and the staff enqueue endpoint at `POST /api/v1/analysis/{id}`. Send a same-origin request with an `Idempotency-Key` header. Migration `20261208000300_enqueue_site_analysis.sql` verifies roster membership and project staff access in the enqueue transaction, captures the current source version, and returns the original job ID when the same request is retried. Reusing the key with a different payload returns 409. The route uses authenticated Supabase sessions. Mock mode is anonymous.

An external worker calls `runAnalysisJob` with its claimed lease, a project reader scoped by ID, a `SiteAnalyzer`, and a `JobQueue`. The worker checks the project ID and source version before analysis and sends validated output to `JobQueue.complete`. The queue adapter owns the final source-version and lease check in its completion transaction.

## Extraction and crawl bounds

- The analyzer inspects static HTML. It checks the home page and follows up to three same-origin business links from that page. Requests run sequentially with a 12-second deadline, up to three redirects per request, and at most 512 KiB per HTML response. It requests identity encoding and rejects encoded responses.
- Each request resolves its destination, checks every returned address, and pins the connection to a validated address. The production worker also needs platform egress controls as specified in the security documentation.
- Business names come from business JSON-LD or explicit site-name metadata. Project names supply the required label when a source name is missing, with an accompanying unknown. Business descriptions, explicitly stated industry and service areas, offer catalogs, and headings beneath services sections supply other facts. Static observations are limited to the inspected pages and do not measure rendered layout or interactive accessibility.
- Manual briefs accept plain text, Markdown headings, and labeled fields such as Business name, Industry, Summary, Service area, and Services. Recognized Indonesian labels include Nama bisnis, Industri, Deskripsi, Area layanan, and Layanan. Offerings can be on separate lines or comma-separated. Manual evidence identifies the brief field.
- Website evidence cites the final page URL and bounded excerpts or static observations. Proposed website images carry source URLs and unknown rights. Separate approval is required to store or render asset bytes.
- Unit tests use local HTML, mocked DNS and HTTP, and an injected job queue. The module adds no package dependencies.
