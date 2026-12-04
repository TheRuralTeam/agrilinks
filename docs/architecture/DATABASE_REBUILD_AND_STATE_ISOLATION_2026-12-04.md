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
