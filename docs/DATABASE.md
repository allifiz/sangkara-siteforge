# Database

Apply the migration using Supabase CLI against a fresh local Supabase stack with `supabase start` and `supabase migration up`. Supabase provides auth.users, auth.uid(), and application roles. The migration runs in a transaction.

Staff accounts define the studio roster. Projects store a source and its version. Project membership links Supabase users to staff or client roles. Analyses are unique by source version. Application writes must increment the source version when the source changes. Persist all three concept positions atomically. Per-project composite foreign keys prevent previews, selections, and revisions from referencing concepts in a different project. Proposals are versioned per project. Approval commands must atomically check proposal version and sent status before recording the actor and timestamp.

Jobs live in a private schema with constrained states, attempts, leases, and indexed claim paths. A worker migration must explicitly grant narrowly scoped access. The foundation migration grants authenticated staff project reads through RLS. Staff roster and membership rows are self-readable. Client delivery, proposal operations, staff mutations, and queue routines need follow-up migrations. See the assigned migration ranges in agent coordination.

The foundation migration was exercised with embedded PostgreSQL and Supabase auth-role stubs. The checks covered staff project isolation, client and anonymous denial, write denial, private queue access, and cross-project foreign keys. Full local Supabase verification remains part of the integration milestone.
