# Database Recovery Program

**Status:** Investigation — not certified  
**Tracking:** [Issue #113](https://github.com/TheRuralTeam/agrilinks/issues/113)

## Objective
Make a fresh Supabase database reproducible using version-controlled migrations, without undocumented state from the remote project.

## Evidence
- The repository has 249 SQL migration files.
- The connected AgriLink migration ledger has 243 entries. Early versions need exact reconciliation against Git history and source files; timestamp-only matching is insufficient.
- Empty replay stops at `20260918020000_route_logistics_emails.sql`: `public.freight_loads` is missing (`SQLSTATE 42P01`).
- Read-only catalog inspection confirms that the live `freight_loads` relation has **42 columns**, 15 constraints, 5 indexes, 6 RLS policies and 10 non-internal triggers. This supersedes the earlier incomplete estimate of 37 columns.
- Historical commit [`c7b7d49`](https://github.com/TheRuralTeam/agrilinks/commit/c7b7d49db1990e7f51eea030faca7e4ada16a252) (2026-10-03) added `20261003000000_freight_driver_location.sql`. Its message states that the migration was applied to the linked database and only its version was recorded; its SQL adds `freight_load_locations`, not the base `freight_loads` table. This is strong evidence that the base freight schema existed outside the committed migration chain before that date.
- Current freight triggers depend on functions and relations including `freight_delivery_evidence`, `email_outbox`, `notifications`, `record_order_transaction_event`, `pre_orders`, `orders`, `products` and `driver_vehicles`. Their source migrations must be mapped before authoring a baseline.
- Generated TypeScript types are not a source of truth for defaults, constraints, policies, triggers or indexes.

## Workstreams

| Stage | Branch | Deliverable | Exit gate |
|---|---|---|---|
| 01 — Migration provenance | `recovery/01-migration-provenance` | Reconcile migration ledger, repository files, Git history and missing SQL artifacts | Every ledger entry has a traceable source or documented disposition |
| 02 — Freight schema recovery | `recovery/02-freight-schema-baseline` | Recover the original freight schema migration from verified evidence | Columns, defaults, constraints, indexes, RLS and dependencies validated |
| 03 — Replay certification | `recovery/03-clean-replay-certification` | Full empty-database replay and schema/ledger checks | All migrations and verification steps pass from zero |

These branches are engineering work areas, not separate release tracks. Integrate through reviewed PRs; do not merge unfinished stages into `main`.

## Recovery rules
1. Search Git history, PR patches and retained artifacts for the original DDL. If no source exists, create a clearly labelled recovery baseline only from a complete, reviewed catalog export and dependency provenance; never present it as the original migration.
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


## Additional clean-replay blocker — notifications (2026-12-08)

The latest isolated replay run [47968516496](https://github.com/TheRuralTeam/agrilinks/actions/runs/47968516496) started the local Supabase stack and began applying migrations. It stopped at:

- Migration: `20251203044748_466a806e-bdbb-47d8-a3ec-424c1692b1ae.sql`
- Statement: `CREATE POLICY "Admins can insert notifications for any user" ON public.notifications`
- Error: `relation "public.notifications" does not exist` (`SQLSTATE 42P01`)

The job log includes a transient container-registry rate-limit message during image pulls, but the stack subsequently started PostgreSQL and applied migrations. The terminal failure was the missing relation above, not Docker startup or registry throttling.

The failing migration contains only the policy definition; it does not create `public.notifications`. The later `20261007103000_notification_push_queue.sql` creates `notification_push_queue` with a foreign key to `public.notifications(id)` and installs an AFTER INSERT trigger on `public.notifications`, so the missing relation is a prerequisite for later notification infrastructure too.

Repository code search did not identify a trustworthy historical base-table migration for `public.notifications`. A later migration (`20260207115921_5c144e77-2893-46ec-83bf-ca216eeab750.sql`) references the table in an admin user-deletion function, but does not create it. Therefore, do not fix this by adding `IF EXISTS` to the policy, creating a guessed table, or moving the policy migration without proving the original schema and its consumers.

### Required next steps

1. Trace the original notifications table DDL through historical branches, PR patches, repository objects and retained schema artifacts.
2. Capture the live table contract read-only: columns/defaults, PK/FKs, indexes, RLS policies, grants, triggers and trigger functions.
3. Compare the recovered contract with every migration that reads or alters `public.notifications`.
4. If the original DDL cannot be recovered, document a reconstructed baseline explicitly and review its compatibility with all later migrations before adding it to the replay chain.
5. Re-run from an empty local database; continue only after this blocker is resolved, and record the next first failure without bypassing it.

**Status:** Not fixed; replay remains uncertified. No production database, migration ledger, payment data, or deployment was changed.


### Read-only production catalog recovered for notifications

A read-only catalog snapshot of the linked project confirms that `public.notifications` currently exists and has 8 columns:

- `id uuid NOT NULL DEFAULT gen_random_uuid()`
- `user_id uuid NOT NULL`
- `type text NOT NULL`
- `title text NOT NULL`
- `message text NOT NULL`
- `read boolean NOT NULL DEFAULT false`
- `metadata jsonb NULL`
- `created_at timestamptz NOT NULL DEFAULT now()`

The live relation has a primary key on `id`, six indexes (including `notifications_user_id_read` and `notifications_user_type_read`), RLS enabled (not forced), and eight policies. The catalog reports **two foreign keys on the same `user_id` column**: one to `public.users(id)` and one to `auth.users(id)`, both cascading on delete. This dual-FK design must be verified against the actual identity model before a baseline is authored; do not silently collapse either constraint.

Three non-internal triggers are present:
- `enqueue_notification_email_trigger` → `enqueue_notification_email()`
- `enqueue_notification_push_trigger` → `enqueue_notification_push()`
- `trg_normalize_buyer_freight_quote_notification` → `normalize_buyer_freight_quote_notification()`

The trigger functions were read from `pg_get_functiondef`. All three are SECURITY DEFINER, owned by `postgres`; their search paths differ (`public, pg_temp` for the email/push enqueue functions and empty for the freight-quote normalizer). The email enqueue function depends on `users` and `email_outbox`; the push enqueue function depends on `notification_push_queue`; the normalizer rewrites freight quote notification type/path metadata.

This is a current-state catalog contract only. It does not prove the original creation timestamp, initial RLS expressions, grants, or historical trigger installation order. The full exact policy expressions and function bodies must be retained in the audit artifact before reconstructing the missing baseline.
