# Internal staging release

## Current decision

Shared staging is **NO-GO** until the checks below pass on the actual sandbox topology. The loopback demo remains suitable for internal fixture review. Production proposal decisions are disabled. This pass ships deployment guards and contracts. Implementation of protected delivery, invitations, and the QA fixes follows in the assigned briefs.

## Sandbox infrastructure checklist

- [ ] Assign an internal owner for the staging application, approved testers, security sign-off, rollback, and log review. Use fictional projects and invite only approved testers.
- [ ] Select an isolated Supabase sandbox with its own URL, publishable key, approved app and worker credentials, auth redirect allowlist, and private storage. Apply the migration chain to a disposable environment first. Confirm RLS and service-only RPC grants and document credential rotation and storage deletion.
- [ ] Configure the sandbox application HTTPS origin as PORTAL_APP_ORIGIN. Use SITEFORGE_DEPLOYMENT=staging and SITEFORGE_MODE=supabase. On generic hosts use the deployed app and worker launchers. Verify Vercel staging uses a non-production deployment environment. Keep localhost demo and fixture settings out of hosted builds and runtimes.
- [ ] Run the worker with a separate sandbox credential and private persistent storage. Restrict outbound crawler traffic, disallow access to internal and metadata networks, and capture evidence from the worker's actual network boundary.
- [ ] Choose a separate HTTPS preview origin and a private artifact store. Start with simulated publication. Enable the protected staging adapter only after the direct-origin, revocation, asset, and thumbnail checks pass. The deployed guard rejects PORTAL_PREVIEW_ACCESS_READY until the serving origin enforces access. Replace the temporary guard only with the protected delivery implementation and its verification.
- [ ] Set explicit origin checks at the trusted edge and verify cookies through that proxy. Scrub invite codes, grants, authorization headers, service keys, and sensitive asset URLs from logs, error responses, analytics, and client bundles. Rate-limit sign-in and preview grants at the trusted boundary.
- [ ] Keep PORTAL_DECISIONS_ENABLED false. Record proposals and revisions using fictional data. Validate that portal decisions are denied through HTTP and the actor-scoped command with the decision policy disabled.
- [ ] Record migration state, sandbox run links, redacted logs, and responsible owners. Document how to disable release, revoke access, pause the worker, and roll back the application independently of database migrations.

## Acceptance criteria

1. The actual deployed app and worker reject mock mode, demo identity flags, dashboard fixtures, and live/test decision overrides at startup. Anonymous, malformed, expired, and revoked identities receive no protected data.
2. Real invite, callback, refresh, sign-out, and session expiry pass through the staging HTTPS origin. Staff roster and membership checks isolate two unrelated projects and a nonmember across browser routes, direct PostgREST calls, and service RPCs.
3. Manual and sandbox website intakes reach three concepts, approved assets, rendered output, and internal release. Job activity updates without manual refresh. Retry and replay preserve state and response shape. The live decision switch stays off.
4. A copied preview link or thumbnail fails from an unrelated session. Membership removal, asset revocation, release revocation and expiry each stop subsequent document, thumbnail, and asset requests at the serving origin, including after warming caches. Internal HTML is sandboxed and isolated from administrative cookies.
5. The worker network policy independently rejects disallowed destinations. Rights checks prevent unapproved assets from entering artifacts. No credentials or tokens appear in client builds or logs.
6. Existing QA workflows and regression suites pass. Agent 07 removes QA-01 and QA-02 expected-failure annotations after verifying their fixes. Record the sandbox review with the release owner before marking staging ready.
