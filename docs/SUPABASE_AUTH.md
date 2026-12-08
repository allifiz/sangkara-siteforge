# Supabase staging authentication plan

Use Supabase Auth with separate sandbox identities and exact allowlisted HTTPS callback URLs. Reuse the server Supabase client and verified getUser result. Derive user identity from the verified session. Authorize staff through the roster and project membership and clients through invitation-backed project membership. Membership changes take effect on the next protected request.

## Work split

- Agent 02 owns staff sign-in, callback and staff sign-out UI. Agent 06 owns client invitations, project membership lifecycle and client auth UI. Agent 01 owns shared session and proxy configuration. Agent 07 independently verifies the flows.
- Require a single exact public app origin on the trusted proxy. Issue Secure, host-only, SameSite cookies and keep them on the administrative origin. Use HttpOnly where the chosen server-only flow supports it. Preserve all Supabase cookie updates through callback, refresh, and response handling. Reject mismatched origins, unexpected forwarded hosts and unsafe redirect destinations.
- Use one-time, expiring invitations bound to the sandbox account and the intended project. Resolve the verified user after code exchange. Apply membership through an atomic, audited server command that checks invitation scope, expiry, and consumption. Replay, wrong recipients and mismatched project IDs fail closed.
- Keep the verified session client separate from service credentials. Restrict direct database grants and make privileged portal operations check current actor, tenant, command and role in the database. Log outcome and request IDs, with no session tokens, invite codes or service keys.
- Verify the active and refreshed session on repeated reads and mutations. Exercise sign-out, expiry and a revoked Auth session using the documented Supabase token/session guarantees. Current project membership and preview rights must be rechecked even while an access token is otherwise valid. Define the acceptable access-token lifetime and logout behavior with the release owner before sign-off.

## Required evidence

Exercise two unrelated projects with distinct staff and invited clients, a signed-in nonmember, roster-less user and an anonymous actor. Check invite acceptance, wrong recipient, expired/replayed invite, OTP or callback errors, safe redirect, tab reload, refresh, expired credentials, sign-out and membership removal. Repeat protected reads and writes via app and direct PostgREST on the real sandbox setup. Inspect cookie scope and flags, authorization responses and cache headers behind the staging proxy. Capture redacted request IDs and outcomes. The QA offline endpoint and database auth stubs are regression coverage. Live session and proxy behavior need sandbox evidence.
