# Database Recovery Program

**Status:** Investigation — not certified  
**Tracking:** [Issue #113](https://github.com/TheRuralTeam/agrilinks/issues/113)

## Objective
Make a fresh Supabase database reproducible using version-controlled migrations, without undocumented state from the remote project.

## Evidence
- The repository has 249 SQL migration files.
- The connected AgriLink migration ledger has 243 entries. Early versions need exact reconciliation against Git history and source files; timestamp-only matching is insufficient.
- Empty replay stops at `20260918020000_route_logistics_emails.sql`: `public.freight_loads` is missing (`SQLSTATE 42P01`).
- Read-only catalog inspection confirms the live freight table has 37 columns, constraints, indexes, RLS policies and triggers. Generated TypeScript types are not a substitute for the full schema contract.

## Workstreams

| Stage | Branch | Deliverable | Exit gate |
|---|---|---|---|
| 01 — Migration provenance | `recovery/01-migration-provenance` | Reconcile migration ledger, repository files, Git history and missing SQL artifacts | Every ledger entry has a traceable source or documented disposition |
| 02 — Freight schema recovery | `recovery/02-freight-schema-baseline` | Recover the original freight schema migration from verified evidence | Columns, defaults, constraints, indexes, RLS and dependencies validated |
| 03 — Replay certification | `recovery/03-clean-replay-certification` | Full empty-database replay and schema/ledger checks | All migrations and verification steps pass from zero |

These branches are engineering work areas, not separate release tracks. Integrate through reviewed PRs; do not merge unfinished stages into `main`.

## Recovery rules
1. Prefer original migration SQL recovered from Git history, PR patches, backups or retained artifacts.
2. Do not invent a baseline from TypeScript types or partial catalog output.
3. Preserve RLS and trace trigger functions to their owning migrations.
4. Do not copy production rows, credentials, auth users, payment records or personal data into fixtures.
5. Validate only against a disposable local Supabase stack.
6. No remote DDL, migration repair, real payments, merge or deployment during this program.

## Definition of done
- [ ] Every remote ledger entry reconciled to a source migration or explicitly explained.
- [ ] Freight base schema restored at the correct historical point.
- [ ] Later migrations apply without hiding missing core objects.
- [ ] Empty-database replay and migration-ledger verification pass.
- [ ] Schema checks cover columns, constraints, indexes, policies and triggers.
- [ ] CI is green and an independent review is complete.
- [ ] Production remains unchanged.
