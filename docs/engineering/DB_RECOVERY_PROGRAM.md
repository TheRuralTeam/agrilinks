# Database Recovery Program

**Status:** Investigation — not certified  
**Owner:** AgriLink engineering  
**Tracking issue:** [#113 — Restore missing migration history and freight schema baseline](https://github.com/TheRuralTeam/agrilinks/issues/113)  
**Scope:** repository migrations and isolated local replay only

## Objective

Make a fresh Supabase database reproducible from version-controlled migrations. A successful run must create the same application schema contract without relying on undocumented state left in the remote project.

## Evidence collected

- The repository tree contains 249 SQL migration files on the engineering foundation branch.
- The connected AgriLink project's migration ledger contains 243 entries. Some early ledger versions do not have an obvious source-file match and must be reconciled by migration name and Git history, not by timestamp guessing.
- A clean replay stops at `20260918020000_route_logistics_emails.sql` because `public.freight_loads` is absent (`SQLSTATE 42P01`).
- Read-only catalog inspection confirms that the live `freight_loads` relation has 37 columns, a primary key, foreign keys, check constraints, indexes, RLS policies and triggers.
- The repository's generated TypeScript types describe only part of that contract; they are not a source of truth for defaults, constraints, policies, triggers or indexes.

## Workstreams

| Stage | Branch | Deliverable | Exit gate |
|---|---|---|---|
| 01 — Provenance audit | `recovery/01-migration-provenance` | Reconcile repository files, remote ledger versions, Git history and missing SQL artifacts | Every ledger entry has a traceable source or a documented disposition |
| 02 — Freight schema recovery | `recovery/02-freight-schema-baseline` | Restore the original freight schema migration from verified evidence | Columns, defaults, constraints, indexes, RLS and dependent triggers are validated |
| 03 — Replay certification | `recovery/03-clean-replay-certification` | Full empty-database replay, ledger and schema checks | All migrations and verification steps pass from zero |

Branches are work areas, not separate release tracks. Changes should be integrated through reviewed pull requests; do not merge unfinished stages into `main`.

## Recovery rules

1. Prefer recovering the original migration SQL from Git history, PR patches, backups or retained artifacts.
2. Do not create a speculative table from TypeScript types or a partial catalog snapshot.
3. Preserve the live table's security boundary. RLS policies and trigger functions must be traced to their owning migrations and dependencies.
4. Never copy production rows, secrets, auth users, payment records or personal data into fixtures.
5. Validate with a disposable local Supabase stack. Do not run DDL, migration repair, payment operations or deployments against the remote project as part of this program.
6. Keep each fix narrow, documented and linked to the tracking issue.

## Current blockers

- The original migration(s) that established `public.freight_loads` are not present as identifiable source files in the current migration directory.
- Early remote ledger versions (including `20251022110852`, `20251022113559` and `20251024093516`) require source recovery and exact reconciliation.
- The freight relation depends on other application objects and has accumulated later policies and triggers. The base table must be separated from later evolution migrations.

## Definition of done

- [ ] Every remote ledger entry is reconciled to a source migration or explicitly explained.
- [ ] The base freight schema is restored at its historically correct point in the migration sequence.
- [ ] Later migrations apply without conditional skips that hide missing core objects.
- [ ] Empty-database replay completes.
- [ ] Migration ledger verification completes.
- [ ] Schema contract checks cover columns, constraints, indexes, policies and triggers.
- [ ] CI is green and the recovery PR has independent review.
- [ ] No production database mutation or deployment occurred during recovery.
