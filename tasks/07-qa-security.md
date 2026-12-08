# Agent 07 — Integration testing and security review

## Scope

Implement and document integration testing and security review within the coordination boundaries.

## Allowed files

tests/ and .github/workflows/. Request edits to shared files through Agent 01.

## Dependencies

The foundation plus module public entry points and credential-free adapters.

## Acceptance criteria

Create a reproducible quality gate and document browser diagnostics. Verify the integrated fixture workflow, tenant isolation, job recovery, and preview boundary. Route fixes to path owners.

## Testing requirements

Run install, lint, format, strict type checks, unit tests, build, Chromium smoke, and local Supabase verification. Keep external credentials out of CI. Follow the shared quality commands in README.md.

Verify the apply-from-empty migration, compound project foreign keys, approved asset reference checks and atomic completion behavior after the worker adapter lands.

## Codex Cloud · Independent validation

Add fixture-based security and regression coverage for provider launch isolation, tenant-scoped event projections, redaction, branch provenance, leases, cancellation uncertainty and retries. Define validation policy and CI release evidence for exact commits, static output, dependencies, prohibited files and commands, sandbox isolation, and responsive Chromium checks. Exercise validator denial independently of the generator. Retain the existing Quick Generate and staging suites. A live compatibility test requires explicit sandbox authorization and must never reuse production credentials or deployment permissions.

Treat independent verification of the exact artifact and serving configuration as the live publication gate for both engines. Retain the Sprint 2 regressions and acceptance checklist.
