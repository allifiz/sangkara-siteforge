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
