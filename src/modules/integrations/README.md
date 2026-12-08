# Integration adapters

The integration module implements the shared `JobQueue`, `ModelProvider`, `LeadSource`, and `PreviewPublisher` contracts. The publishing API accepts a project ID in the route, a JSON body with `previewId`, and an `Idempotency-Key` header. The publication enqueue RPC checks staff roster and project membership and locks the preview in the same transaction as enqueue. Publication has no intermediate preview state. The completion transaction records deployment ID and URL together.

## Queue and worker

Apply `20261208000500_integration_jobs.sql` after the foundation migration. The jobs and deployment reservation tables live in the private schema. Only the trusted Supabase service role can call the integration RPCs. Keep `SITEFORGE_QUEUE_SERVICE_KEY` server-side. The API uses `POST /api/v1/publishing/{id}` with a verified cookie session. Mock sessions are anonymous by default. Use a disposable Supabase database or injected queue for test workers.

On an external worker, call `runConfiguredPublication` with an artifact reader, a permission verifier and a cancellation signal. The function claims and processes up to one publication per call. The artifact reader resolves the immutable storage key and must bound reads to 8 MB. Its bytes are UTF-8 JSON of the form `{"files":[{"path":"index.html","base64":"..."}]}`. Compute the artifact SHA-256 over those exact bytes. Supply only approved static HTML, CSS, and supported images. The verifier checks that the snapshot assets have current preview-specific permission and that the bundle represents that authorized snapshot. Other job kinds can use the same durable queue with their own handlers.

Claiming increments attempts and creates a fresh token. Retryable failures and expired leases use exponential delays of 2 seconds up to 256 seconds, with up to three attempts for analysis, concepts and rendering, and nine for publication. Explicit failures with a terminal code end the job immediately. For an ambiguous completion, read `queue.state(jobId)` before retrying work. If completion is unconfirmed, leave the lease to expire so a later claim can reconcile the result.

## Providers

- 9Router expects an OpenAI-compatible API base including its version path. Set `SITEFORGE_9ROUTER_BASE`, `SITEFORGE_9ROUTER_KEY`, and `SITEFORGE_9ROUTER_MODEL`. The adapter sends retrieved context as a separate user message and accepts a JSON object. The caller validates the returned object against its task schema.
- LeadFlow expects an HTTPS base that serves `GET /leads/{reference}` with a bearer token, a `{ name, website? }` response, and HTTP 404 for a missing lead. Set `SITEFORGE_LEADFLOW_BASE` and `SITEFORGE_LEADFLOW_KEY`. This endpoint shape is the fixture contract pending confirmation with the live service.
- The publisher uses a private, initialized GitHub archive repository and a dedicated Vercel preview project. Configure `SITEFORGE_PREVIEW_GITHUB_REPOSITORY`, `SITEFORGE_PREVIEW_GITHUB_TOKEN`, `SITEFORGE_PREVIEW_VERCEL_PROJECT_ID`, `SITEFORGE_PREVIEW_VERCEL_PROJECT_NAME`, `SITEFORGE_PREVIEW_VERCEL_TOKEN`, and optionally `SITEFORGE_PREVIEW_VERCEL_TEAM_ID`. Before passing `allowExternalPublication: true`, verify the repository has no automation triggered by archive refs and the Vercel project has preview access protection, no application environment variables and no production domain. Use scoped credentials for the pre-existing repository and preview project.
- Missing credentials select deterministic mocks. Use mock publication in a fixture database because it persists an `example.invalid` URL through the same completion transaction.

GitHub publishes an immutable ref under `siteforge-preview/<operation>` and verifies the existing tree when recovering a partial operation. Vercel looks up the same operation in deployment metadata. It uses a durable, lease-fenced reservation before sending the create request. If a worker stops after reservation or the create outcome is ambiguous, retries reconcile by metadata without sending a second create. If reconciliation exhausts the attempt budget, an operator needs to verify the outcome with Vercel before clearing the reservation or requeuing. The publisher returns only a ready isolated HTTPS deployment.

## Verification

The credential-free TypeScript tests run with `npm test`. To run the transactional assertions against an existing disposable local Supabase database with both migrations applied:

```sh
psql "$LOCAL_DATABASE_URL" -v ON_ERROR_STOP=1 -f src/modules/integrations/queue-regression.sql
```

The SQL assertions roll back their fixtures. They also run on embedded PostgreSQL with the same Supabase auth roles and an `auth.users` test stub.
