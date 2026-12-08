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
- [x] Empty-database replay and migration-ledger verification pass (run [48028081314](https://github.com/TheRuralTeam/agrilinks/actions/runs/48028081314)).
- [ ] Schema checks cover columns, constraints, indexes, policies and triggers.
- [ ] CI is green and an independent review is complete.
- [ ] Production remains unchanged.


## Resolved first clean-replay blocker — notifications baseline recovery (2026-12-08)

The isolated replay run [47968516496](https://github.com/TheRuralTeam/agrilinks/actions/runs/47968516496) started its local Supabase stack and applied migrations until:

- Migration: `20251203044748_466a806e-bdbb-47d8-a3ec-424c1692b1ae.sql`
- Statement: `CREATE POLICY "Admins can insert notifications for any user" ON public.notifications`
- Error: `relation "public.notifications" does not exist` (`SQLSTATE 42P01`).

The transient container-registry rate-limit responses recovered; they were not the terminal failure.

No historical table-creation migration could be recovered from the repository, so a clearly labelled reconstructed baseline was added:

- `supabase/migrations/20251106120747_notifications_reconstructed_baseline.sql`
- It is ordered after the existing 2025-11-06 migration sequence and before the 2025-12-03 policy migration.
- It creates the 8-column table, primary key, both catalog-observed cascading user foreign keys, five non-primary indexes and RLS.
- It restores recipient/admin/definer base policies observed in the linked catalog. Later policy changes remain in their existing migrations.
- It does not copy production rows, credentials, auth users or payment data.
- The dual `user_id` foreign keys are intentionally retained because both are present in the live catalog; changing that model is a separate review.

The linked project's catalog was queried read-only. It reports 8 columns, 3 constraints (PK + 2 FKs), 6 indexes including the PK index, 8 policies, RLS enabled/not forced, and 3 non-internal triggers. Trigger functions and grants were captured for the recovery analysis. The current catalog is evidence for a reconstructed baseline, not proof of the original migration's timestamp or historical policy provenance.

### Validation status

- [x] Root cause confirmed from the workflow job log.
- [x] Live table contract captured with read-only catalog queries.
- [x] Reconstructed baseline added to the recovery branch.
- [ ] Empty-database replay passes the notifications migration and all later migrations.
- [ ] Full schema/ledger verification passes.
- [ ] Independent review and CI pass.

The next replay is the acceptance test. If it reaches a new missing relation or incompatible migration, record and repair that next root cause; do not suppress errors with `IF EXISTS` or mark migrations applied manually.

**Safety:** No remote DDL, migration-ledger repair, production data mutation, payment operation, merge to `main`, or deployment was performed.


## Next clean-replay blocker — duplicate receipt policy (2026-12-08)

After the reconstructed notifications baseline was applied successfully, the next replay reached `20251203044841_25deee48-33dd-4cf2-bfb3-6d08f06a0f0b.sql` and failed with `SQLSTATE 42710`: policy `Usuários podem ver suas próprias fichas` already exists on `public.fichas_recebimento`.

The source is confirmed: `20251105095534_abe88fbf-55ad-4425-8b5b-503924ed0268.sql` already creates the same policy. The December migration then attempts to create it again, with the intended narrower `TO authenticated` scope. The December migration now explicitly drops the prior policy before recreating it with the authenticated-only scope. This is a deterministic replacement, not a broad error suppression. A later December migration also replaces this policy with its hardened expression.

Validation pending: rerun the full empty-database migration chain and record the next first failure. No remote migration ledger or production schema was changed.


The subsequent replay reached the same December policy migration and exposed two additional duplicate policy names: `Usuários podem atualizar suas próprias fichas` and `Usuários podem deletar suas próprias fichas`. Both are created by the November 5 baseline and recreated by the December 3 migration. The December migration now explicitly drops each prior policy before recreating it with `TO authenticated`, matching the already-applied SELECT-policy replacement. The insert policy is differently named (`inserir` in the November baseline versus `criar` in December), so it is intentionally not dropped. Replay remains pending after this correction.


## Recovered schema evidence supplied for freight baseline (2026-12-08)

A user-provided schema-only dump (`Texto colado(20261208-024932).txt`) contains 93 `CREATE TABLE public.*` definitions. Its `public.freight_loads` definition has exactly 42 columns, matching the previously captured linked-catalog column count. It also exposes the current table's primary key and eight named foreign-key constraints, including the late-added `vehicle_id`, `supplier_id` and `buyer_id` references. This is useful current-state structural evidence for reconstructing the missing table history.

The dump explicitly warns that it is context-only and table/constraint order may not be executable. It contains no `CREATE INDEX`, `CREATE POLICY`, `CREATE TRIGGER`, `CREATE FUNCTION`, `ALTER TABLE` or type definitions. It therefore cannot safely be applied as a migration or used alone to infer the historical initial `freight_loads` shape. The initial baseline must be separated from columns introduced by later migrations and cross-checked against their exact SQL before authoring a migration.

## Next clean-replay blocker — seeded production admin identity (2026-12-08)

Replay passed the notifications and receipt-policy migrations and then failed in `20251210131755_a3d28d84-9e7c-41af-8982-84e7221b1b9a.sql` with `SQLSTATE 23503`: it inserts hard-coded production UUID `eb918895-0477-4bba-b0b7-b12f23e15f9a` into `user_roles`, but no such user exists in the empty local database.

The migration now grants the bootstrap `admin` role using an `INSERT ... SELECT` from existing `public.users` joined to `auth.users`, matching the known admin email. This preserves the grant when the account exists in a populated environment while making a clean replay independent of production identities. `ON CONFLICT DO NOTHING` preserves idempotency without assuming a particular conflict target. No user or auth record is seeded by the migration.

Validation pending: rerun the full empty-database migration chain from zero.


## Latest clean-replay blocker — duplicate admin notification policy (2026-12-08)

The replay run [47974383675](https://github.com/TheRuralTeam/agrilinks/actions/runs/47974383675) successfully started the isolated Supabase stack and applied migrations through `20251210131755`. It then failed in `20251215032037_a0129d1c-25fd-4ff8-b851-971c24937315.sql` with `SQLSTATE 42710`: policy `Admins podem ver todas as notificações` already exists on `public.notifications`.

Root cause: the reconstructed November notifications baseline pre-created an administrative SELECT policy that is explicitly owned by the December 15 migration. The subsequent `20251215113901` migration already drops and recreates that policy, confirming that its intended lifecycle belongs to the later migration rather than the reconstructed baseline.

Correction: removed only that administrative policy from the reconstructed baseline. The December 15 migration remains authoritative for creating it, and the later December 15 migration retains its explicit replacement. Recipient-scoped baseline policies remain intact. This is a provenance correction, not an `IF NOT EXISTS` workaround.

Validation: CI for the previous commit passed; the clean replay is pending rerun on this correction. Production remains unchanged.


## Next clean-replay blocker — missing conversations baseline (2026-12-08)

After removing the duplicate administrative notification policy from the reconstructed notifications baseline, replay run [47975183382](https://github.com/TheRuralTeam/agrilinks/actions/runs/47975183382) passed migrations through `20251210131755` and entered `20251215032037_a0129d1c-25fd-4ff8-b851-971c24937315.sql`. It then failed with `SQLSTATE 42P01`: relation `public.conversations` does not exist.

The same migration creates the administrative SELECT policy for conversations, so the missing relation must exist before that migration. Repository search found no committed `CREATE TABLE public.conversations` migration. The user-provided schema-only dump supplies its 10-column current shape; the linked database catalog was queried read-only to verify exact column defaults, five foreign keys (including the duplicate auth/public user references), five secondary indexes, RLS state and current policies.

A reconstructed baseline was added as `20251106120748_conversations_reconstructed_baseline.sql`, before the December 15 policy migration. It restores the table, observed FK actions, indexes and recipient-scoped owner policy. It deliberately leaves `Admins podem ver todas as conversas` to its existing owner migration `20251215032037`. The baseline is labelled reconstructed, not original historical DDL.

The replay runner also encountered transient Docker registry `toomanyrequests: Rate exceeded` responses; retries recovered and the migration replay proceeded. That registry throttle was not the terminal failure.

Validation pending: replay from an empty database on the new commit. Production schema and migration ledger remain read-only.


## Next clean-replay blocker — identity-specific root-admin seed (2026-12-08)

Replay run [47975800616](https://github.com/TheRuralTeam/agrilinks/actions/runs/47975800616) passed the reconstructed conversations baseline and the December 15 policy migrations. It then failed in `20251229091713_1618a93c-efd7-4d88-853c-c513f27ba224.sql` with `SQLSTATE 23503`: the migration inserted a hard-coded production user UUID into `user_roles` even though that identity is absent from a clean database.

The linked project's read-only check confirmed the referenced identity exists in the populated project, but it is not the support identity used by the earlier bootstrap migration. The migration is now conditional: it promotes and grants the legacy identity only when the matching `public.users` and `auth.users` records both exist. It does not create an auth or public user in a clean database, and it does not grant the role to a substitute account.

Repository search of all `INSERT INTO [public.]user_roles` migration statements found this as the remaining UUID-specific seed; the other role insertions derive from existing root-admin users or the configured support email.

Validation pending: rerun the complete empty-database chain on the updated branch. No remote data or migration ledger was modified.

## Reconstructed missing public directory tables — ads and Green Points (2026-12-08)

The clean replay advanced through the earlier auth, notifications, conversations, freight, sourcing and payment migrations. It then reached `20261202223853_restrict_anonymous_table_read_surface.sql` and failed because `public.agrilink_ads` was absent (`SQLSTATE 42P01`). The migration's single `GRANT SELECT` statement names multiple public relations; PostgreSQL aborts the statement at the first missing relation.

Read-only catalog inspection confirmed that `agrilink_ads` exists in the linked project with 13 columns, its check and FK constraints, an active-listing partial index, RLS enabled and four policies. The user-provided schema-only dump independently contains the same table shape. Repository search found no table-creation migration. A reconstructed baseline was added immediately before the grant migration:

- `20261202223852_agrilink_ads_reconstructed_baseline.sql`
- Recreates the catalog-observed columns, checks, cascading `auth.users` FK, partial index and four RLS policies.
- The baseline is explicitly marked reconstructed, not original historical DDL.

The next replay exposed the next missing relation in that same grant statement: `public.green_point_products`. Repository search found no creation migrations for either Green Points table. The supplied schema dump contains both definitions; read-only catalog queries confirmed their current constraints, FK action, index and RLS policies. Added:

- `20261202223851_green_points_reconstructed_baseline.sql`, ordered before the ads baseline.
- It restores `green_points` and `green_point_products`, their catalog-observed checks, cascading FK, availability index, RLS and four policies.
- No production rows or user data are copied.

### Validation checkpoint

- [x] Confirmed the exact missing relation from the clean-replay job log.
- [x] Cross-checked definitions against the user-provided schema snapshot and linked catalog.
- [x] Added narrowly scoped, provenance-labelled baselines in timestamp order.
- [x] CI passed for the preceding commit (`b67faa5a4e53c8546f809a27333d58071946de03`).
- [x] Clean replay on commit `04c71dbc2dfce1b708d03b5112553beac6041df1` passed in [run 48028081314](https://github.com/TheRuralTeam/agrilinks/actions/runs/48028081314).
- [x] The workflow's post-replay migration-ledger verification passed.

**Safety:** These changes are confined to the recovery branch and isolated CI replay. No remote DDL, migration-ledger repair, production data mutation, merge to `main`, or deployment was performed.