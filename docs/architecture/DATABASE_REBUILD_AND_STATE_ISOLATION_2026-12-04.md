# AgriLink database rebuild and state isolation

Date: 2026-12-04
Branch: `refactor/database-state-isolation-20261204`

## Objective

Rebuild the migration chain reproducibly while preserving the live production ledger and enforcing three independent domains:

- Commercial: pre-order acceptance, rejection and cancellation.
- Financial: payment intent, bank/provider confirmation, allocation, reconciliation and payout.
- Logistics: freight assignment, pickup, transit, evidence and buyer receipt.

A transition in one domain must not silently mutate another domain. Cross-domain work must be an explicit, authorised, idempotent application command or orchestration transaction with an audit record.

## Migration history policy

1. Never delete or rewrite a migration version already recorded in the production ledger.
2. An unapplied local migration may be replaced, consolidated or removed only after proving it is not needed by an applied remote migration and after a clean replay.
3. Do not use `migration repair` to make the ledger appear green without matching SQL.
4. Do not use `db push` against production until every local/remote version is classified by content, not filename alone.
5. Preserve a machine-readable reconciliation report: exact match, timestamp/name alias, applied remotely but source missing, local-only/unapplied, and same-version content divergence.
6. Keep production read-only during this rebuild. No data migrations, account activation, provider activation or payment/payout calls.

## Bootstrap correction

Production has `pre_orders` and `orders` before the tracked migration chain. The historical migration `20251105095640` enables RLS on `orders`; therefore both base tables must exist before it runs.

The original attempt placed the orders baseline at `20251105095641`, after the RLS migration. This branch consolidates the verified `pre_orders` and `orders` base definitions into `20251105095639_pre_orders_baseline.sql`, before `20251105095640`, and removes the late baseline. The schema was inspected through read-only catalog queries. A full replay is still required to validate every later dependency.

## Cross-domain coupling confirmed in production

The following trigger paths were inspected:

| Trigger | Current effect | Required design |
|---|---|---|
| `sync_pre_order_after_freight_load_status` | Freight cancellation writes `pre_orders.status='cancelled'` | Remove implicit commercial mutation; cancellation is a separate commercial command |
| `trg_complete_pre_order_after_buyer_receipt` | Buyer receipt writes `pre_orders.status='completed'` | Receipt completes logistics only; commercial state remains independent |
| `trg_release_marketplace_allocations_after_buyer_receipt` | Buyer receipt releases blocked financial allocations and creates driver settlement | Replace with explicit settlement command after bank/payment confirmation and delivery gates |
| `cancel_freight_load_after_pre_order_cancellation` | Commercial cancellation cancels freight and payment intents | Separate cancellation/refund orchestration; never silently mutate finance/logistics |
| `create_freight_load_after_pre_order_acceptance` and `trg_create_freight_load_for_accepted_pre_order` | Acceptance creates a freight load | Replace with explicit logistics creation/assignment command; inspect application callers before removing |

The existing buyer receipt RPC already checks buyer identity, delivered state and delivery evidence, and records the receipt event. It should remain a logistics command. Its side-effect triggers are the coupling to remove.

## Required command boundaries

- Commercial commands: accept/reject/cancel a pre-order; require role/ownership and commercial invariants.
- Logistics commands: create freight load, assign driver, confirm supplier handover, pickup, transit, delivery evidence and buyer receipt.
- Financial commands: confirm actual bank/provider credit, reconcile payment, create immutable allocations, release eligible allocations, create payout intents and record payout proof.
- Each command must use row locks where needed, idempotency, least-privilege grants and append-only audit/outbox events.
- A buyer-uploaded payment proof is evidence only; it is not bank confirmation.
- Supplier/driver payout remains blocked until verified incoming funds and evidence-backed buyer receipt.

## Validation gates

1. Clean local replay from an empty Supabase database.
2. Content-based remote ledger reconciliation; no remote ledger writes.
3. SQL tests proving commercial, financial and logistics state independence.
4. P2P tests for beneficiary setup, bank proof, admin confirmation, reconciliation, receipt archive and duplicate/idempotency handling.
5. Browser E2E with synthetic users only.
6. Review security grants/RLS and generated types.
7. Only then prepare a controlled production migration/deployment plan.

## Current status

- Corrected bootstrap ordering committed on this branch.
- Production was queried read-only.
- No production migrations or payment actions were executed.
- Cross-domain trigger replacements and P2P E2E are not yet complete.
- Do not merge this branch or run production migration push until all validation gates pass.

## Clean replay validation update — 2026-12-04

The first clean replay reached migration `20251203044748_466a806e-bdbb-47d8-a3ec-424c1692b1ae.sql` and failed because `public.notifications` did not exist. Production catalog inspection confirmed that this table exists remotely with columns `id, user_id, type, title, message, read, metadata, created_at`, references to both `auth.users(id)` and `public.users(id)`, RLS enabled, and five supporting indexes.

A reconstruction baseline was added immediately before the failing policy migration:
`20251203044747_notifications_baseline.sql`.

The next replay exposed duplicate RLS policy creation on `public.fichas_recebimento`. The migration `20251203044841_25deee48-33dd-4cf2-bfb3-6d08f06a0f0b.sql` was made deterministic by dropping only the five exact policy names it recreates, then recreating the intended policies.

The following replay reached `20251210131755_a3d28d84-9e7c-41af-8982-84e7221b1b9a.sql` and failed because it hard-coded an admin UUID that does not exist in an empty database. A read-only production ledger query confirmed version `20251210131755` is not registered in production. The migration was therefore adjusted on this branch to select the support user's ID by email from `auth.users` joined to `public.users`, and insert no row when that optional account is absent. It no longer embeds a personal UUID.

The replay for code commit `6c02d17d4b01060a8b39efa28505573eb2b0c7fa` was cancelled. The subsequent run `47244740829` on documentation commit `9a94d3616ab99eda50da5cdc5b002460bc4006d3` completed with failure: migration `20251215032037_a0129d1c-25fd-4ff8-b851-971c24937315.sql` attempted to create an admin SELECT policy on `public.conversations`, which was absent in the empty replay database. A read-only production catalog query confirmed the table exists in production, while version `20251215032037` is not registered in the production migration ledger.

These are local chain corrections only. No production migration was applied. Further replay failures may expose additional historical assumptions. Do not consider the chain validated until the complete replay and application-level tests pass.


### Conversations replay dependency

Production catalog inspection identified the existing `public.conversations` schema: UUID primary key; user, participant and peer references; title/message/timestamp/unread/avatar fields; five foreign-key constraints; supporting lookup indexes and a unique participant-pair index; and RLS enabled.

The migration chain had no earlier tracked migration creating this table. Added reconstruction baseline `20251215032036_conversations_baseline.sql` immediately before the admin-policy migration. It uses `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS` and enables RLS, so it reconstructs the missing clean-database dependency and is a no-op for an already-existing table. This is a local branch correction only; no production DDL was run.

New baseline commit: `72719a1418719bbc4466c23b558bf459ef9ab7fb`. A new clean replay is required. Do not treat the migration chain as validated until that run completes successfully and all later migrations/tests pass.


## Root-account bootstrap replay correction — 2026-12-04

The replay after the conversations baseline passed migrations `20251215032036` and `20251215032037`, then failed at `20251229091713_1618a93c-efd7-4d88-853c-c513f27ba224.sql`. That migration inserted a fixed user UUID into `user_roles` even when the application user did not exist in an empty database.

Read-only production ledger queries confirmed that versions `20251229091713`, `20251229092141` and `20251229092945` are not registered in production. The three unapplied local migrations were made replay-safe:
- `20251229091713`: update the optional root profile and insert its admin role only by selecting an existing `public.users` row.
- `20251229092141`: grant the fixed permission set only by selecting the existing root profile as both grantee and grantor.
- `20251229092945`: optional super-root update remains a no-op if the account is absent; the SECURITY DEFINER function now uses `SET search_path = ''` and schema-qualified references.

The canonical repository's historical clones `agrilinksLast` and `agrilinks-e4e411ee` still contain the original fixed-UUID seed migrations. They were not modified and must not be treated as migration sources.

Latest migration code commit: `ecf4e97fc660f68ccf52bb36fc17c1f057f98dc9`. The clean replay for this commit was in progress at the time of the repository audit. The CI workflow was also expanded to run on `refactor/**` pushes and PRs targeting `audit/**`; this change requires a fresh CI result.

No production migration was applied. The optional root-account seed is local schema-history bootstrap only and must not be interpreted as permission to change any live account. Full replay and SQL behavior tests remain required.


## Public-view schema correction — 2026-12-04

The replay after the root-account seed correction advanced through `20260207230007` and `20260805004210`, then failed at `20260904000000_public_views_neutral_policy.sql` because the view referenced `public.users.display_name`, which does not exist in production or in the clean baseline. The same local view also referenced `bio` and `description` on `users`, which are not present in the production users table.

Read-only production ledger query confirmed version `20260904000000` is not registered. Read-only catalog inspection confirmed the production `users_public` view exposes only `id, full_name, avatar_url, user_type, agent_code, province_id, municipality_id, created_at`. The local migration was corrected to match those verified public-safe fields and to exclude contact/authentication fields. The local `products_public` view now uses `security_invoker = true` so base-table grants and RLS are enforced; later migrations continue to own the active-catalogue shape and security hardening.

Correction commit: `87df08d5e5e7dc62a0b2be148c9af86ccb172765`. This remains a local replay correction only; no production view or table was changed. A fresh clean replay is required.


## Authentication migration correction — 2026-12-04

The clean replay passed `20260904000000_public_views_neutral_policy.sql` and failed at `20260904010000_auth_signup_login_hardening.sql`: PostgreSQL rejected `CREATE OR REPLACE FUNCTION public.sync_user_email_verified(uuid) RETURNS void` because the existing function signature returns boolean.

Read-only production ledger query confirmed version `20260904010000` is not registered. Production catalog inspection confirmed `sync_user_email_verified(uuid)` returns boolean. The same local migration also accepted a client-provided `referred_by_agent_id` and reused the full signup trigger during email confirmation.

The unapplied local migration was rewritten to preserve the boolean contract, require the authenticated user (or service role), check `auth.users.email_confirmed_at` before synchronising the profile flag, resolve referrals only from a validated agent code, and use a dedicated email-confirmation trigger that does not replay signup/audit logic. Trigger-only functions have client EXECUTE revoked and SECURITY DEFINER functions pin an empty search path.

Added:
- `supabase/tests/auth_signup_login_hardening_fixture.sql`
- `supabase/tests/auth_signup_login_hardening.test.sql`
- A CI step to run those tests against an isolated PostgreSQL database.

Migration correction commit: `73af9757ca1a5ce94e52e58e1324650a0848af62`. Test/CI wiring commits: `6bd1f6f37e41a6c7facc42ac8d385ee2d3ec316b`, `645e8316c1d838bd1dd85bfc6e281880787e4048`, `2b3769df52dc998ed659fe5f22dcb10bfc3eb80e`, `d4b10a4b68e6ac97b7174054c72f3b7e33ae9b48`. A new clean replay and auth SQL test result are still required.


### Follow-up: preserve the final email verification invariant

A subsequent production ledger query showed that `20260917170000_auth_rpc_hardening` and `20261009112404_secure_agent_referrals_and_code_validation` are already registered in production. They must not be rewritten. The former redefines `sync_user_email_verified(uuid)` with the older boolean contract but without checking `auth.users.email_confirmed_at`; it would overwrite the stronger function from the earlier unapplied migration during a clean replay.

Added forward migration `20261204130000_harden_email_verification_truth_source.sql` to reassert the source-of-truth check after all existing auth hardening migrations. It preserves the boolean RPC signature, rejects missing/anonymous identity using `COALESCE(auth.role(), '')`, checks the Auth confirmation timestamp, pins an empty search path and restricts grants.

The isolated auth test now simulates the legacy RPC override before applying this forward migration, then tests the final function. This avoids editing any migration already recorded in production.

Forward migration commit: `a0eb82128e3865b380e5eaafbfba3274c9913068`. Test override: `957333a7e36f092d8d1ccce77b76d34308b97848`. CI wiring: `fa3b288cdec5ea392d3f1254a2a645f168d07ac7`. New CI and clean replay results are pending.


## Privileged account seeds removed from migrations

A read-only production query confirmed the designated root profile already has `is_root_admin=true`, `is_super_root=true`, an admin role and administrative permission rows. The local migrations `20251229091713` and `20251229092141` no longer seed a fixed UUID; `20251229092945` retains only the `is_super_root` column/function definition. Production account data was not changed.

The account-specific operation is now separate from schema replay:
- `supabase/scripts/bootstrap-root-admin.psql`
- `docs/operations/ROOT_ADMIN_BOOTSTRAP.md`

The script validates the supplied ID/email against `auth.users`, requires confirmed email and an existing `public.users` profile, grants the role/permissions transactionally and writes an audit event. It is not run by CI and has not been executed against production.

The read-only migration audit script now detects fixed UUID seeds for privileged roles, permissions and root-flag promotion. CI invokes it with `--check`.


### Support administrator seed removed

A read-only production check confirmed the designated support account already exists with the admin role and `is_root_admin=true`. Migration `20260105163207` is not registered in production. Its email-specific privilege promotion was removed from the canonical branch; the UUID-based seed in `20251210131755` was also removed. The historical clone PR branches retain their original SQL for these timestamp aliases because the versions map to applied production migrations; changing those files would break ledger content reconciliation.

The schema chain now defines the privilege structures but does not create or promote environment-specific admin identities. Use the separate trusted-operator bootstrap procedure.


## Production ledger source recovery

A clean replay failed at `20260917170000_auth_rpc_hardening.sql` because `public.request_email_confirmation(text)` was absent. Production catalog inspection confirmed the function exists. A read-only search of the production migration ledger identified the exact applied source versions `20251107143143`, `20251107143222` and `20251114120903`; the three migration files were restored byte-for-byte from their recorded SQL statements. The latter defines the missing function.

The same reconciliation found five local files whose version numbers were already applied remotely but whose contents diverged. The exact production SQL was restored for `20260917170000`, `20260917173000`, `20260927090000`, `20260928100000` and `20260928130000`. Any desired changes from those local variants must be reintroduced as forward migrations, never by editing the applied versions.

The 2025 privileged-account seeds were separated from the schema chain. Production already has the designated root/support identities and grants. The data-only local aliases were removed from active replay; the `is_super_root` column/function was recreated without identity promotion in `20251229092946_super_root_schema_only.sql`. This keeps clean schema replay independent of real account UUIDs/emails.

The preliminary raw-content reconciliation found 242 production ledger rows and 250 local migration files at the inspected commit, with 40 exact same-version matches, 44 same-version divergences, 60 exact-content timestamp aliases and 98 remote rows without a raw local text match. Five divergences have since been restored. Because Supabase stores parsed statement arrays, raw string differences are not proof of semantic divergence; the remaining entries require normalization and classification. No production ledger writes were made.

Current-head clean replay and the remaining reconciliation are still pending. Do not treat the database as certified.


### Replay blocker: legacy CHECK on users.user_type

The clean replay reached `20251106120747_users_user_type_enum_column.sql` and failed with SQLSTATE `42883`: `operator does not exist: user_type_enum = text`. The root cause is now identified from the original baseline: `public.users.user_type` starts as `text` with a generated `users_user_type_check` constraint, while the later migration converts the column to `public.user_type_enum`. PostgreSQL cannot revalidate that text-bound CHECK expression after the column type changes.

A read-only production ledger query confirmed version `20251106120747` is not registered remotely. The migration was corrected on this validation branch to drop only the known legacy constraint before casting the column; the enum itself enforces the allowed values. If the production column is already the enum, the migration remains a no-op.

Correction commit: `694bc159b3b06887201d1530141e2aac2da09e20`. A new clean replay is required before considering this fixed.

### Two-repository scope and initial mobile findings

The code audit is restricted to `TheRuralTeam/agrilinks` and `TheRuralTeam/mobileagri`.

- Web repository inventory: 707 tracked files; main contains CI, Vitest, strict TypeScript, ESLint, npm audit, SQL fixtures and a clean Supabase replay workflow.
- Mobile repository inventory: 191 tracked files; main contains 152 files under app/source/config/migrations, Expo Router, TypeScript and EAS configuration. Its current PR #1 adds a mobile CI workflow and delivery-evidence UI; the PR checks on commit `8b149792215645b4bec57f89228fe89f81a1a728` completed successfully.
- Mobile `.env` is tracked, but the inspected file contains only `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`; no service-role/private/token/password variable was found. The mobile repository also tracks local Supabase CLI metadata under `supabase/.temp/`, including project reference and a pooler hostname (no password in the inspected pooler URL). These are configuration hygiene findings, not evidence that a privileged key was exposed. Recommend removing local-only files from version control, adding an `.env.example`, and keeping publishable client configuration in managed build environments.
- Mobile payment code still calls `create-order-payment` and sends `multicaixa_reference`; a repository-wide search found no matching Edge Function in the web repository. The existing web operations audit already records that this function is absent, the provider ID does not match the current provider catalogue, and mobile checkout does not share the web `pre_orders`/AgriLink recipient/intent contract. Do not enable mobile production checkout until the shared contract is implemented and tested.
- Mobile tracking uses Expo background location and calls `update_freight_tracking_location`. This requires real device testing and platform-specific permission handling; Expo documents that background location stops when the app is terminated on Android and that removing the app from recents varies by device vendor. Do not promise continuous GPS while offline or after force-stop; queue-and-retry/offline telemetry and explicit stale-location UI are required.
- Mobile Supabase auth currently persists native sessions through AsyncStorage. Expo/Supabase docs distinguish AsyncStorage from secure storage; evaluate a platform-specific SecureStore adapter for native session material while retaining a supported web adapter. This is a hardening recommendation, not a confirmed session theft vulnerability.
- Latest replay run `47251831773` failed at the enum conversion; separate marketplace SQL integration fixtures and frontend build/type/lint job `47251831686` passed. The latter does not validate the full migration chain.

External reference baselines consulted: Supabase Expo/React Native quickstart and Auth guidance; Expo Location and TaskManager versioned docs; OWASP MASVS Storage controls. References are implementation guidance, not certification of this product.


### Replay blocker: historical auth RPC migration statement boundaries

The clean replay now passes the `user_type_enum` conversion, notifications baseline, duplicate-policy handling, and conversations baseline. It then stopped at `20260917170000_auth_rpc_hardening.sql` with a syntax error because the local file concatenated five dollar-quoted function definitions and fourteen REVOKE/GRANT commands without statement terminators.

This version is already registered in the production migration ledger. A read-only query retrieved its 19 stored statements; their SQL bodies match the local file in the same order. The repair adds only the missing semicolon delimiters between those same statements (five `$$;` function terminators and fourteen command terminators); it does not change function bodies, signatures, grants, or privileges. This is a serialization correction to reproduce the already-recorded statements, not a new production migration or a change to production history.

Commits: `8e715871add44fd05db9d136841c99974ffc2ba2` (initial delimiter correction) and `95f41168e99d0c193cdd8e6782f9c8800218581c` (restore the exact two-character dollar quote delimiters). A new replay is required.

### Production Supabase Advisor snapshot — 2026-12-04

Read-only Supabase Advisor results returned the following findings:

Security:
- 27 tables have RLS enabled but no policies (INFO). Confirm each is intentionally inaccessible to `anon`/`authenticated`; do not add permissive policies simply to clear the warning.
- 1 extension (`pg_net`) is installed in `public` (WARN).
- 2 `SECURITY DEFINER` functions are executable by `anon` (WARN): `submit_public_contact` and `validate_agent_code`. These may be intentional public endpoints; review input validation, rate limiting and exact grants.
- 118 `SECURITY DEFINER` functions are executable by `authenticated` (WARN). This is not automatically a vulnerability; review each function's actor checks, role/permission checks, search_path, exposed schema and minimum EXECUTE grants.
- Leaked-password protection is disabled (WARN); enable in Auth settings after operational review.

Performance:
- 72 foreign keys lack covering indexes (INFO).
- 137 RLS policies re-evaluate auth/current-setting calls per row (WARN); review conversion to `(select auth.uid())` / `(select auth.jwt())` where semantically equivalent.
- 66 indexes are currently unused (INFO); do not drop without workload/retention analysis.
- 161 multiple permissive policy findings (WARN); inspect OR semantics and redundant policies before consolidation.

These are a point-in-time production snapshot, not proof that all findings are exploitable. Remediation must be table/function-specific and regression-tested; no advisor remediation or production setting was changed in this audit.


### Replay blocker: duplicate-trigger cleanup statement boundaries

After the auth RPC migration was replayed successfully, the clean database reached `20260917173000_remove_duplicate_triggers.sql` and failed because nine consecutive `DROP TRIGGER` commands had no semicolon delimiters. The production ledger confirms this version is already registered and stores the same nine commands as separate statements. Added only the missing semicolons; trigger names and intended removals are unchanged.

Correction commit: `2b3619816cd82f5afe028bcb6b8e06a80c2c118d`. The next clean replay must verify this and all subsequent migrations.


### Missing freight_loads baseline discovered

After the trigger statement delimiters were corrected, replay advanced through the auth/email migrations and failed at `20260918020000_route_logistics_emails.sql`: `public.freight_loads` did not exist. A read-only production catalog inspection confirmed the table exists with 42 columns, its primary/foreign keys, quote/routing checks, QR and pre-order indexes, and RLS. Repository migration search found no earlier creation migration; later migrations only alter/reference the table. This is a second schema reconstruction gap, not a production table outage.

Confirmed `20260918015000` is not registered in the production migration ledger. Added `20260918015000_freight_loads_baseline.sql` before the first trigger that needs the table. It reconstructs the production columns, constraints and indexes, enables RLS, and intentionally leaves `vehicle_id` to the later driver-vehicle migration (which creates `driver_vehicles` first). On production, `CREATE TABLE IF NOT EXISTS` and `CREATE INDEX IF NOT EXISTS` are no-ops because the table and indexes already exist.

Baseline commit: `59407d7cd7165d07fca73bf4b5fef54f4a86cdc3`. Clean replay must now verify the full chain, including later policy/trigger migrations and all SQL tests.


### Replay blocker: PSP wallet migration statement serialization

The clean replay passed the reconstructed `freight_loads` baseline and the logistics-email trigger migration, then stopped at `20260927090000_psp_wallet_foundation.sql` with a syntax error at the first `DROP POLICY`. A read-only production ledger query confirmed this migration is already applied and contains 36 separate statements (from `BEGIN` through `COMMIT`). The local file had concatenated them without delimiters.

Rebuilt the local migration file from the exact 36 statement bodies stored in the production ledger, joined with semicolon terminators. No function body, table definition, policy, privilege, or transaction ordering was changed. This is the same statement-boundary normalization used for the earlier already-applied auth hardening migration.

Correction commit: `99b7169100820de26b5b28c2f9fc0e74a85f42c5`. A new clean replay must verify the full migration chain again.


### State-isolation hardening — implementation candidate

Production read-only catalog inspection confirmed three cross-domain freight triggers:
- `trg_complete_pre_order_after_buyer_receipt` changed commercial `pre_orders.status` to `completed` on a logistics receipt event.
- `trg_release_marketplace_allocations_after_buyer_receipt` changed financial `payment_allocations.status` to `available` and created settlement records on the same logistics event.
- `sync_pre_order_after_freight_load_status` changed commercial order status to `cancelled` when a freight load was cancelled.

A separate production trigger inspection found two triggers invoking the same idempotent `create_freight_load_for_accepted_pre_order()` function. The duplicate legacy trigger was removed; the guarded trigger remains.

Branch-only changes:
- Removed the automatic receipt-to-allocation-release trigger from the not-yet-applied `20261123160000_marketplace_payment_allocations_and_release.sql`.
- Added `admin_release_marketplace_allocations_after_delivery(uuid)` in `20261130100000_financial_p0_reconciliation_and_snapshot.sql`. It requires `assert_payment_admin()`, a succeeded payment intent, matching immutable snapshot, matching independent `authorized_payment_reconciliations` row and bank-credit evidence, delivered load, supplier handover, driver pickup/delivery evidence, buyer receipt, exact three-allocation reconciliation, and a different administrator from the bank-credit reviewer (four-eyes control). It is idempotent, creates supplier/driver payout intents only after release, writes payout and audit logs, and calls a strict settlement helper.
- Removed the legacy fallback that created freight settlement from an offered price and hard-coded 8% commission when no bank-credit snapshot existed.
- Added `20261204150000_separate_financial_release_and_commercial_completion.sql` to remove the production triggers/functions that let logistics receipt/cancellation mutate commercial status or release financial allocations, and to remove the duplicate freight-load creation trigger.
- Updated SQL regression tests: buyer receipt must leave the commercial pre-order accepted; allocations remain blocked after delivery and buyer receipt; only a separate admin command after bank reconciliation and delivery evidence releases the three allocations; a second release is a no-op. CI now runs these tests.

The commercial-cancellation-to-logistics trigger `cancel_freight_load_after_pre_order_cancellation` remains as a protective cancellation cascade for now. It is not a payment or delivery completion trigger; a future explicit cancellation orchestration RPC should replace it once the web/mobile cancellation call sites are migrated. This is an acknowledged remaining cross-domain coupling.

These changes are candidate code only. They have not been applied to production. The clean migration replay and isolated PostgreSQL integration tests must pass before review or merge.


### Replay blocker: admin pre-order audit migration statement boundaries

The next replay reached `20260928100000_admin_pre_order_status_audit.sql` and failed at the first `DROP POLICY` because the local file concatenated the transaction and SQL commands without semicolon delimiters. The production ledger confirms the version is already applied and stores 12 individual statements. Reconstructed the local file by joining those exact 12 stored statement bodies with semicolon terminators; no function body, policy, grant, or transaction content was changed.

Correction commit: `80e07ed85367da7855acd54bb71c3ab987d5238a`. Replay must continue from this point.

### Mobile-only migration inventory and canonical tracking migration

The mobile repository contains 12 Supabase migration files. None of their version IDs is registered in the production migration ledger, and 11 versions were absent from the web migration tree. Production catalog checks show that most of their tables/columns already exist, but several mobile functions have different signatures or are not present; this is schema-history drift, not proof that all mobile features are deployed correctly.

The tracking subset was reconciled first:
- Production `freight_tracking_locations` has identity-always primary key, load/driver foreign keys, latitude/longitude checks, load/time and driver indexes, RLS enabled, participant-only SELECT policy, no anon access, and authenticated EXECUTE on the RPC.
- Production `update_freight_tracking_location(uuid,double precision,double precision)` accepts only the assigned driver while the load is `in_transit`, and the client role cannot directly INSERT/UPDATE the table.
- The exact production function body matches the mobile migration. The migration version `20261012150000` is not registered in production.
- Added canonical web migration `20261012150000_freight_tracking_locations_and_rpc.sql`, preserving the production auth-user foreign key and policy/grant boundaries. It creates the tracking table/RPC for clean replay and is idempotent against the existing production objects.

Commit: `a60d8241696fd4541da185ba76983e510a848738`. The other mobile-only migrations (ads, Green Points, user connections, profile cover, product processing/unit fields and map locations) still need object-by-object reconciliation before the mobile migration directory can be retired. Do not run `supabase db push` from the mobile repository.


### Replay blocker: identity guard function missing from clean chain — 2026-12-04

The latest clean replay (47254133562, commit 79cdee2f307b146e882655a1f64484d5fc107313) successfully started the local Supabase stack and applied migrations through 20261007103000_notification_push_queue.sql. It then failed at 20261007110000_identity_gates_for_legal_operations.sql because the migration attaches triggers to freight_loads and futures_contracts that call public.enforce_identity_for_market_action(), but the function had no earlier tracked creation in the clean chain.

A read-only production query confirmed:
- 20261007110000 is not registered in the production migration ledger.
- public.enforce_identity_for_market_action() exists in production.
- Its production definition is SECURITY DEFINER with search_path TO public, pg_temp, requires an authenticated actor, allows root/super-root administrators, and otherwise requires the current user's identity_document.
- Direct EXECUTE is not granted to anon or authenticated; the function is intended for trigger invocation.

The original definition was recovered from the repository's archived source migration and compared with the live function. Added 20261007105000_restore_identity_guard_function.sql immediately before the trigger migration, using the live production function definition and revoking direct client execution. This restores the missing schema dependency without editing an applied migration or granting clients direct function access.

Correction commit: 08338d21c480b72564ecf17f02a3bb8a2c95fd64. A new clean replay is required. The previous run's job was initially labelled as stack startup failure by the workflow summary, but its detailed log confirms that Docker/Supabase started correctly and SQL replay failed at the identity guard dependency.

### Current validation snapshot

- Web CI run 47354133490: passed lint, npm audit gate, Deno type checks, TypeScript, tests, build and isolated marketplace SQL integration tests.
- Clean replay run 47354133562: failed at the missing identity guard function described above; corrected on the branch, not yet replayed.
- Mobile targeted workflow 47352627470: TypeScript, Expo compatibility, Android static bundle and targeted lint passed. Full-repository ESLint failed with 153 errors and 41 warnings; do not label the whole mobile repository lint-clean.
- Branch comparisons against main: web refactor branch 198 commits ahead/0 behind; mobile freight parity branch 55 commits ahead/0 behind. These are large integration deltas and require PR-level review, not automatic merge.
- No production migration, account activation, payment, payout or deployment was performed.


## Production ledger reconciliation checkpoint — 2026-12-05

This checkpoint compares the live Supabase migration ledger with the current candidate branch at commit `210b990a6a49e7b24a83cb7ba4a7ff87dcd85366`. All production queries in this checkpoint were read-only.

### Version inventory

| Inventory | Count |
|---|---:|
| Versions recorded in production | 242 |
| Migration files in candidate branch | 278 |
| Production versions with no same-version file in candidate branch | 104 |
| Candidate migration versions not recorded in production | 140 |
| Changed/renamed migration files whose version is already recorded in production | 51 |

The 104 production versions missing from the candidate branch are also absent from the current `main` migration tree. This is pre-existing source/ledger divergence; it cannot be repaired by blindly restoring files from `main`. The 140 local-only versions include reconstruction baselines, historical aliases and forward changes; they must be classified by their SQL contents and dependencies, not treated as a single set of migrations to push.

The 51 changed/renamed applied versions are especially important: Supabase will not replay an already-recorded version merely because its local SQL changed. Any intended behavioral changes in those files must be represented by new forward migrations, with explicit validation against the production catalog.

### Live schema and workflow observations

- Production contains `p2p_beneficiary_accounts` and `payment_authorized_recipients`; the former currently has zero account rows. The latter has two records, neither active. No account identifiers or holder details are included in this report.
- Production does not yet have the P2P archive columns or the `admin_list_p2p_beneficiary_accounts()` / `admin_archive_p2p_beneficiary_account(uuid,text)` RPCs. Those are candidate forward-migration changes only.
- Production currently exposes the legacy `release_marketplace_allocations_after_buyer_receipt()` trigger function. The candidate migration `20261204150000_separate_financial_release_and_commercial_completion.sql` removes that trigger/function, while the explicit release command is defined in a separate candidate migration. This change has not been applied to production.
- The production freight schema already has supplier handover, driver pickup/delivery and buyer receipt timestamps. This confirms the evidence columns exist; it does not prove every state transition or authorization path works end-to-end.
- The production ledger's latest version is `20261203195752`. No production migration push, migration repair, DDL, account activation, payment or payout was performed.

### Required reconciliation method

1. Export the exact 242 production migration entries and normalize each stored statement without changing statement order or transaction boundaries.
2. Compare statement arrays with candidate SQL, classifying each version as exact, formatting-only, same-version semantic divergence, remote-only, local-only reconstruction baseline, or local-only forward migration.
3. For remote-only versions, recover the exact source SQL from the authoritative migration ledger/API or a verified backup. Do not synthesize a replacement from the current schema and label it as the historical source.
4. For same-version semantic divergences, restore the exact applied source file in the canonical history and move desired changes into a new, later forward migration.
5. For timestamp aliases, preserve the actual remote version and map the local file only after proving statement equivalence; never rename an applied migration to a different version as a shortcut.
6. Generate a production forward-migration plan from the live catalog diff, then validate it against an isolated copy/staging project with production-like schema (without production customer data).
7. Require a backup/restore rehearsal, lock and runtime-impact review, idempotency checks, post-migration assertions and rollback/forward-repair instructions before any production window.

### Current candidate CI evidence

On commit `210b990a6a49e7b24a83cb7ba4a7ff87dcd85366`, GitHub Actions completed successfully:
- Build: success.
- Isolated marketplace SQL integration tests: success.
- Full clean Supabase migration replay from zero: success.

These checks certify the candidate's empty-database replay and the covered isolated tests. They do not reconcile the 242-row production ledger, validate the production upgrade path, prove all application workflows, or authorize production deployment.

**Gate:** keep PR #102 draft and do not merge, run `db push`, repair the production ledger, or deploy until the content-based ledger reconciliation and production upgrade rehearsal are complete.


### Critical live trigger finding — financial release is still coupled to buyer receipt

A further read-only production inspection confirmed that these triggers are still installed on `public.freight_loads`:

- `trg_release_marketplace_allocations_after_buyer_receipt` → `release_marketplace_allocations_after_buyer_receipt()`
- `trg_complete_pre_order_after_buyer_receipt` → `complete_pre_order_after_buyer_receipt()`
- `sync_pre_order_after_freight_load_status` → `sync_pre_order_with_freight_load()`

The live release trigger checks the legacy `pre_orders.payment_status = 'paid'`, delivery timestamps and a driver evidence row, then changes matching `payment_allocations` from `blocked` to `available` and invokes the freight settlement helper. It does **not** require the explicit `authorized_payment_reconciliations` record or the independent second administrator required by the candidate release command. The completion trigger also changes the commercial pre-order to `completed` from a logistics receipt event.

The candidate state-isolation migration removes these triggers/functions. The candidate explicit command `admin_release_marketplace_allocations_after_delivery(uuid)` requires an independently reconciled successful payment intent, matching immutable snapshot, evidence-backed delivery and buyer receipt, exactly three reconciled allocations, and a different administrator from the bank-credit reviewer. The isolated SQL behavior tests exercise the hold/release boundary and idempotency.

Production currently has zero `payment_allocations` rows and zero active P2P beneficiary accounts. The two existing official recipient records are inactive. Therefore the audit found an unsafe live trigger path, but no existing marketplace allocation rows were found to have been released by it. The absence of current rows does not make the trigger safe for future transactions.

**Operational priority:** do not create/enable marketplace allocation-producing payment traffic or run new financial tests against production while this trigger remains installed. Keep production read-only and prepare a reviewed forward migration that removes the implicit release path before enabling the allocation workflow. Do not apply that migration until the complete production migration plan, backup and rollback/forward-repair plan are approved. No production trigger, allocation or payment record was changed during this inspection.
