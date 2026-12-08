# Freight Loads — Schema Recovery Audit

**Status:** Evidence collected; original DDL not recovered  
**Source project:** AgriLink Supabase `oqcrfqtlfqwrxxmsjpaf`  
**Method:** Read-only PostgreSQL catalog queries and Git history/code search  
**Tracking:** [Issue #113](https://github.com/TheRuralTeam/agrilinks/issues/113)

## Executive finding

The clean replay fails at `20260918020000_route_logistics_emails.sql` because `public.freight_loads` is absent. The linked database contains the relation, but no repository migration creates its base table.

Historical commit [`c7b7d49`](https://github.com/TheRuralTeam/agrilinks/commit/c7b7d49db1990e7f51eea030faca7e4ada16a252) (2026-10-03) added `freight_load_locations` and states that the migration had already been applied to the linked database, with only its version recorded. It does not create `freight_loads`.

GitHub code search found two disposable test fixtures that define reduced versions of `freight_loads`; neither is a production baseline. They omit most production columns, constraints, policies, indexes and triggers. They must not be copied into a production migration.

## Current production catalog snapshot

Read-only catalog inspection returned **42 columns**, **15 constraints**, **5 indexes**, **6 RLS policies**, and **10 non-internal triggers**.

### Columns

| # | Column | Type | Nullable | Default |
|---:|---|---|---|---|
| 1 | id | uuid | no | gen_random_uuid() |
| 2 | created_by | uuid | no | — |
| 3 | driver_id | uuid | yes | — |
| 4 | contract_id | uuid | yes | — |
| 5 | order_id | uuid | yes | — |
| 6 | product_id | uuid | yes | — |
| 7 | product_name | text | no | — |
| 8 | weight_kg | numeric | no | 0 |
| 9 | origin_label | text | no | — |
| 10 | origin_lat | double precision | yes | — |
| 11 | origin_lng | double precision | yes | — |
| 12 | destination_label | text | no | — |
| 13 | destination_lat | double precision | yes | — |
| 14 | destination_lng | double precision | yes | — |
| 15 | pickup_date | date | yes | — |
| 16 | offered_price | numeric | yes | — |
| 17 | currency | text | no | 'Kz' |
| 18 | status | text | no | 'agendado' |
| 19 | notes | text | yes | — |
| 20 | accepted_at | timestamptz | yes | — |
| 21 | in_transit_at | timestamptz | yes | — |
| 22 | delivered_at | timestamptz | yes | — |
| 23 | created_at | timestamptz | no | now() |
| 24 | updated_at | timestamptz | no | now() |
| 25 | pre_order_id | uuid | yes | — |
| 26 | driver_offered_price | numeric | yes | — |
| 27 | driver_price_method | text | yes | — |
| 28 | driver_quote_status | text | no | 'not_offered' |
| 29 | route_distance_km | numeric | yes | — |
| 30 | route_duration_minutes | integer | yes | — |
| 31 | qr_token | text | no | compact generated UUID |
| 32 | supplier_id | uuid | yes | — |
| 33 | buyer_id | uuid | yes | — |
| 34 | supplier_handover_confirmed_at | timestamptz | yes | — |
| 35 | driver_pickup_confirmed_at | timestamptz | yes | — |
| 36 | driver_delivery_confirmed_at | timestamptz | yes | — |
| 37 | buyer_receipt_confirmed_at | timestamptz | yes | — |
| 38 | driver_arrived_at | timestamptz | yes | — |
| 39 | vehicle_id | uuid | yes | — |
| 40 | driver_commitment_confirmed_at | timestamptz | yes | — |
| 41 | buyer_quote_approved | boolean | no | false |
| 42 | supplier_quote_approved | boolean | no | true |

### Constraints

- Primary key: `freight_loads_pkey(id)`
- Foreign keys: `created_by → users(id)`; `driver_id → users(id)`; `buyer_id → auth.users(id) ON DELETE SET NULL`; `supplier_id → auth.users(id) ON DELETE SET NULL`; `contract_id → digital_contracts(id)`; `order_id → orders(id)`; `pre_order_id → pre_orders(id) ON DELETE CASCADE`; `product_id → products(id)`; `vehicle_id → driver_vehicles(id) ON DELETE SET NULL`.
- Checks: driver offered price range; driver price method in `manual|suggested`; driver quote status in `not_offered|pending_buyer_approval|approved|rejected`; positive route distance; positive route duration.

### Indexes

- `freight_loads_pkey` — unique btree(id)
- `freight_loads_pre_order_id_uidx` — unique partial btree(pre_order_id) where not null
- `freight_loads_pre_order_idx` — partial btree(pre_order_id) where not null
- `freight_loads_vehicle_id_idx` — btree(vehicle_id)
- `ux_freight_loads_qr_token` — unique btree(qr_token)

### RLS policies

Six policies are present:
- `AgriLink admins can read dashboard freight_loads`
- `Marketplace and freight participants can read loads`
- `Owner or admin can delete freight loads`
- `Owner or assigned driver can update freight loads`
- `Owners can create freight loads`
- `Pre-order buyers can view linked freight loads`

The full expressions are available from the source catalog query in the investigation record. Do not simplify or replace these policies without an authorization review.

### Triggers and function dependencies

Ten non-internal triggers are installed:
- `email_freight_status_changed` → `enqueue_freight_email()`
- `set_freight_load_order_participants` → `set_freight_load_order_participants()`
- `trg_guard_freight_delivery_status` → `guard_freight_delivery_status()`
- `trg_guard_freight_handover_before_transit` → `guard_freight_handover_before_transit()`
- `trg_keep_supplier_freight_approval_nonblocking` → `keep_supplier_freight_approval_nonblocking()`
- `trg_log_freight_transaction_event` → `log_freight_transaction_event()`
- `trg_notify_supplier_of_driver_quote` → `notify_supplier_of_driver_quote()`
- `trg_notify_verified_drivers_of_preorder_load` → `notify_verified_drivers_of_preorder_load()`
- `trg_require_identity_for_freight_load` → `enforce_identity_for_market_action()`
- `update_freight_loads_updated_at` → `update_updated_at_column()`

These functions depend on other objects including `email_outbox`, `users`, `pre_orders`, `products`, `freight_delivery_evidence`, `notifications`, `record_order_transaction_event()`, `auth.uid()`, `is_root_admin()`, `is_super_root()`, and `update_updated_at_column()`. Their definitions and owning migrations must be mapped before installing triggers in a clean replay.

## Provenance analysis

1. No source migration creating `public.freight_loads` was found in the current repository migration directory.
2. GitHub code search found only two reduced test fixtures with `CREATE TABLE public.freight_loads`; both are explicitly test-only and have different subsets of columns.
3. The October 3 migration assumes the base relation already exists.
4. Later migrations add columns and constraints to the table. A baseline containing all 42 current columns would conflict with those later `ADD COLUMN` operations unless the migration history is carefully normalized and each change is reconciled.


## Confirmed later schema evolution

A source scan of migrations that explicitly alter `public.freight_loads` established these later additions:

| Migration | Confirmed change |
|---|---|
| `20261007070000_freight_load_qr_access_and_pdf.sql` | Adds `qr_token` |
| `20261014110000_driver_accept_load_pickup_and_gps_workflow.sql` | Adds `driver_arrived_at` |
| `20261123120000_purchase_delivery_evidence.sql` | Adds `driver_arrived_at`, `supplier_handover_confirmed_at`, `driver_delivery_confirmed_at`, `buyer_receipt_confirmed_at`; installs delivery-evidence guards |
| `20261124180000_three_party_freight_negotiation.sql` | Adds `buyer_quote_approved` and `supplier_quote_approved`; installs negotiation/notification triggers |
| `20261126180102_driver_vehicle_registration.sql` | Adds `vehicle_id` referencing `driver_vehicles(id)` |
| `20261126233809_remove_daily_driver_limit_and_enforce_vehicle_maintenance.sql` | Adds `driver_commitment_confirmed_at` |

This confirms that a baseline containing all 42 present-day columns would collide with later migrations unless those migrations are deliberately normalized and tested. Several current fields (including `pre_order_id`, `driver_offered_price`, `driver_price_method`, `driver_quote_status`, route metrics, `supplier_id` and `buyer_id`) still have no verified original-addition migration in the repository scan. Their historical origin remains unresolved.

### Reconstruction status

| Work item | Result |
|---|---|
| Current production catalog | Captured read-only |
| Current indexes, constraints and RLS policy names | Captured read-only |
| Trigger names and function dependencies | Captured read-only |
| Later migration additions listed above | Confirmed from source migrations |
| Original base `CREATE TABLE` | Not found in Git history/code search so far |
| Initial RLS policy/trigger definitions | Not yet attributed to source migrations |
| Safe baseline migration | **Not authored** — insufficient historical provenance |


## Historical QA baseline and replay evidence discovered on 2026-12-08

The missing base table was not wholly unrecovered: PR #107 already contains a candidate reconstruction at `supabase/migrations/20260918015000_freight_loads_baseline.sql`. It creates `freight_loads` before the email-trigger migration, creates the append-only `freight_load_events` ledger, and intentionally leaves `vehicle_id` to the later driver-vehicle migration.

The latest inspected PR #107 replay (run [47958148172](https://github.com/TheRuralTeam/agrilinks/actions/runs/47958148172), commit `108a2444`) applied this baseline and many subsequent migrations. It failed later at `20261012062411_registar_fornecedores_e_cotacoes_confirmadas.sql` with:
`ERROR: function public.is_agrilink_admin() does not exist (SQLSTATE 42883)`.

This is important: the freight baseline is no longer the first observed blocker in the current QA chain. The next missing dependency is an admin predicate used by sourcing RLS policies.

### Catalog-verified helper restoration

Read-only production inspection recovered:
- Signature: `public.is_agrilink_admin() RETURNS boolean`
- Language/volatility: SQL / STABLE
- Security mode: invoker (not SECURITY DEFINER)
- `search_path = ''`
- Logic: JWT `app_metadata.role = admin`, JWT `app_metadata.is_admin = true`, or the existing support-account email check.
- ACL: EXECUTE for PUBLIC, `anon`, `authenticated`, `service_role`, and owner.

The exact catalog definition and observed role grants were added as a QA recovery migration:
`supabase/migrations/20261012062300_is_agrilink_admin_helper.sql`
on the validation branch, commit `c404e4e9584cc6d8d70738da23d73aa516c29e67`.

This migration is deliberately adjacent to, and immediately precedes, the first observed consumer at `20261012062411`. It is not yet certified. The next clean replay must confirm this exact migration applies and then expose any subsequent missing dependency. No production DDL was run.

## Decision

**Do not author or apply a speculative baseline yet.** The live catalog snapshot describes the current endpoint, not the original table at the point before September 18. The historical DDL must be recovered from an old branch, PR patch, backup/export, or other source artifact. If unavailable, a reconstructed baseline must be explicitly labelled and paired with reviewed, replay-safe amendments for every later schema change.

## Next technical actions

- Search historical branches, PR diffs and repository objects for the original `CREATE TABLE` DDL.
- Build a column/constraint evolution matrix from each later migration that alters `freight_loads`.
- Recover the baseline at its true chronological position, then reconcile later migrations without silently skipping operations.
- Add a disposable integration test that asserts the full schema contract, RLS policy set and trigger/function set.
- Run full empty-database replay and migration ledger verification.

## Safety boundary

All catalog reads used for this audit were read-only. No production DDL, data, payments, migration ledger or deployment was changed.


## Reproducible catalog audit

The repository now includes a read-only query at [`supabase/audits/freight_loads_schema_snapshot.sql`](../../supabase/audits/freight_loads_schema_snapshot.sql). It exports the relation definition metadata (columns/defaults, constraints, indexes, RLS policies, triggers and trigger function definitions) as JSON without reading application rows or changing the database.

The query was validated against the linked project's catalog using an independent count query: **42 columns, 15 constraints, 5 indexes, 6 policies, 10 non-internal triggers, RLS enabled**. This validates the inventory counts, not the historical origin of the DDL.
