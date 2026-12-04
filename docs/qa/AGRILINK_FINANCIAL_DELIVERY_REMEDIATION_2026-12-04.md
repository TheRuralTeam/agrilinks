# AgriLink — Financial and delivery remediation dossier

**Date:** 2026-12-04  
**Status:** NOT APPROVED FOR E2E CERTIFICATION  
**Scope:** Marketplace checkout, P2P bank reconciliation, supplier handover, freight lifecycle, delivery evidence, buyer receipt and payout release.

## Executive status

This branch contains targeted backend, web and mobile corrections. It is isolated from `main`. No production data, financial transaction, beneficiary, provider setting or account was modified. No user email address was used to create or access an account.

The work is not an E2E certification. Production still has migration and payment-activation blockers, and browser-based role journeys have not been executed.

## Confirmed production findings

### 1. Legacy supplier-handover RPC bypass

The production function `confirm_freight_handover(uuid)` is executable by authenticated users and its current body accepts overly broad freight states without enforcing the paid-order and `at_pickup` gate. The newer `confirm_supplier_handover(uuid)` performs the required checks.

**Correction prepared:** a backward-compatible `confirm_freight_handover(uuid)` wrapper delegates to `confirm_supplier_handover(uuid)`. Authenticated clients retain compatibility; anonymous execution is revoked. This prevents older mobile clients from bypassing the new policy.

### 2. Ambiguous delivery-status update

The production `advance_freight_load_status(uuid,text)` contains an unqualified `delivered_at` reference inside an `UPDATE`, while `delivered_at` is also a PL/pgSQL output parameter. The isolated SQL test reproduced PostgreSQL SQLSTATE `42702` on the delivery transition.

**Correction prepared:** qualify the table column and add a follow-up migration to replace the production function. The historical migration source was also corrected so a clean replay uses the fixed definition.

### 3. Missing P2P administration objects

Read-only production inspection found that the following objects are absent even though current frontend code calls the corresponding RPCs:

- `p2p_beneficiary_controls` and `p2p_beneficiary_control_events`
- `admin_list_p2p_beneficiaries()`
- `admin_set_p2p_beneficiary_control(uuid,text,text)`
- `admin_list_p2p_beneficiary_control_events(uuid)`
- `admin_list_p2p_orders_ready_for_reconciliation()`
- `admin_create_p2p_beneficiary_application(...)`
- `admin_review_p2p_beneficiary_application_with_level(...)`

The production `p2p_beneficiaries` table also lacks `verification_level`, and `p2p_manual_bank_configuration` does not exist. A read-only comparison found **15 functions** defined by `20261201120000_p2p_manual_bank_transfer_controls.sql` but absent in production, including `admin_configure_p2p_manual_bank`, `admin_set_p2p_verification_level`, `admin_review_p2p_beneficiary_application_with_level`, `submit_p2p_beneficiary_bank_account`, `admin_verify_p2p_bank_account`, `get_p2p_order_payment_instructions` and `admin_reconcile_complete_p2p_order`. This blocks manual-bank configuration, beneficiary verification, payment instructions and P2P reconciliation.

The repository migration `20261201120000_p2p_manual_bank_transfer_controls.sql` adds that column, configuration table and RPCs, but it is absent from the production migration ledger. The fund-origin trace table `p2p_fund_traces` is also absent from production; its repository migration `20261201221800_p2p_fund_origin_trace.sql` is not recorded remotely. The payment-proof migration `20261202140600`, reconciliation-queue migration `20261202141800`, nomination migration `20261202143100` and receipt-archive migration `20261202210000` are likewise absent from the remote ledger. The queue and receipt-v2 code depend on the missing fund-origin trace table.

A valid-timestamp migration now restores the missing beneficiary-control objects. These P2P migrations remain unapplied in production; their dependency chain must be validated before deployment.

### 4. Payment activation is not ready

Read-only production checks found no payment intents, payment allocations or marketplace payouts. The configured payment providers are disabled, and the existing authorized beneficiary is not active/verified. Consequently, a real buyer-to-supplier/driver settlement journey cannot be certified yet.

### 5. Migration source is not fully reproducible

The production migration ledger and active repository migration filenames contain multiple version/name mismatches. The remote-applied receipt RPC repair migration `20261203195752_repair_production_payment_receipt_rpcs_and_qualify_recipient_id.sql` was missing from `main`; its source has been restored to this branch.

The local migration chain first failed because `pre_orders` was referenced by an RLS migration before its base table existed. After adding `20251105095639_pre_orders_baseline.sql`, the next replay exposed a second missing base table: `orders`, referenced by `20251105095752` before creation. Production schema was inspected read-only (columns, constraints and indexes), and `20251105095751_orders_baseline.sql` was added before that RLS migration. The replay is running again; no full clean-schema replay has passed yet.

The invalid-timestamp finance migration `20261201240000_finance_beneficiary_controls_and_receipts.sql` was not present in the production ledger. It was removed from the active chain and its required objects were separated into valid, scoped migrations.


### 6. Cross-domain state coupling violates the required architecture

A new read-only inspection of production trigger definitions found two direct cross-domain writes:

- `sync_pre_order_with_freight_load()` changes `pre_orders.status` to `cancelled` when a freight load is cancelled.
- `complete_pre_order_after_buyer_receipt()` changes `pre_orders.status` to `completed` when buyer receipt is confirmed.

These triggers violate the required separation between commercial and logistics state. A freight cancellation must not silently cancel the commercial agreement, and a logistics receipt must not rewrite the commercial lifecycle. The next corrective migration must remove those implicit writes while preserving append-only audit events and the logistics evidence gates. Financial release must remain a separately authorised, idempotent transition that checks both confirmed bank credit and valid delivery/receipt evidence; it must not be a blind side effect of a freight status update.

The current production trigger `release_marketplace_allocations_after_buyer_receipt()` also performs a financial state transition from the logistics receipt event. Its gate checks paid order, handover, pickup, delivery and evidence, but the architecture should move this into an explicit settlement command/worker with an idempotency key and an immutable audit event, rather than allowing the logistics trigger to mutate the financial ledger directly.

## Changes in this branch

### Web and database

- Supplier handover action is gated by paid order and `at_pickup`.
- Driver delivery requires recipient, photo, signature and GPS evidence.
- Buyer can inspect signed evidence before confirming receipt.
- Current production triggers still couple buyer receipt to commercial completion and financial allocation release; this is now a confirmed architecture violation to remove before certification.
- Admin freight operations refreshes on load/evidence events and displays signed evidence.
- Supplier and buyer views refresh on relevant freight Realtime events.
- Finance overview now reads payment intents, allocations, payout intents and active freight loads instead of presenting hardcoded zero escrow/transit values.
- The finance view surfaces unallocated payments and available allocations without payout intents as reconciliation exceptions.
- SQL tests are being executed against isolated PostgreSQL fixtures, not production.

### Mobile

- Replaced the revoked legacy freight-advance RPC with `advance_freight_load_status(uuid,text)`.
- Aligned mobile transitions with `accepted → at_pickup → in_transit → delivered`.
- Uses the strict supplier-handover RPC.
- Added delivery evidence capture and buyer receipt visibility.
- Removed fixed 8%/92% settlement presentation in favour of recorded settlement values.

## Validation evidence and remaining quality debt

- Web CI run `47229889863`: **build job PASS** and **isolated PostgreSQL SQL integration job PASS**. The SQL job exercised supplier handover, delivery evidence, buyer receipt, payment allocations and payout-release gates.
- The first clean replay failed because `pre_orders` was referenced before creation. `20251105095639_pre_orders_baseline.sql` now creates it before the historical RLS migration `20251105095640`; a second full replay is running in GitHub Actions via `.github/workflows/supabase-clean-migration-replay.yml` (CLI 3.5.0, isolated local Supabase, no production credentials). Its result is pending.
- Mobile TypeScript and targeted ESLint for the freight files passed.
- Full mobile repository ESLint reports **153 errors and 41 warnings**.
- Mobile dependency audit reports **22 vulnerabilities: 14 moderate, 7 high and 1 critical**.
- Expo SDK compatibility check reported **11 dependencies** out of alignment with the installed SDK 57.0.27 (expected patch versions around 57.0.34).
- Browser E2E with buyer, supplier, driver and admin accounts has not been run.

## Release blockers

1. Reconcile repository migration versions with the remote migration ledger before any production migration push.
2. Complete a reproducible local Supabase schema baseline and run all SQL integration tests.
3. Remove cross-domain trigger writes and implement explicit, idempotent orchestration between commercial, financial and logistics state machines.
4. Apply the P2P dependency chain in order only after the clean replay and ledger mapping are proven: bank configuration → fund-origin trace → payment proof/beneficiary receipt → reconciliation queue → beneficiary nominations → beneficiary controls/audit.
5. Reconcile remote migration versions with source files using content/schema evidence; never bulk-repair the ledger by timestamp alone.
6. Enable a supported payment method and verify the real beneficiary through the approved administrative process.
7. Run browser E2E using synthetic local users for buyer, supplier, driver and admin; include negative, duplicate, cancellation, network-loss and premature-release scenarios.
8. Resolve mobile dependency vulnerabilities, Expo version drift and repository-wide lint debt before mobile release.

## Production safety

- No production INSERT, UPDATE, DELETE, migration or financial RPC was executed during this remediation.
- All production database inspection was read-only.
- No real user email addresses were used.
- No funds were transferred, no provider was enabled, and no beneficiary was activated.
- Do not merge/deploy the migrations until the ledger reconciliation and isolated SQL validation are complete.
