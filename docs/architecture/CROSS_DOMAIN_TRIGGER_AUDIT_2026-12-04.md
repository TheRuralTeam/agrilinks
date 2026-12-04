# Cross-domain trigger audit — 2026-12-04

## Scope and method

Read-only inspection of the production PostgreSQL catalog for triggers and function definitions on `pre_orders`, `freight_loads`, `payment_intents`, and `payment_allocations`. This document records observed behaviour; it does not authorize or perform production changes.

## Confirmed cross-domain coupling

| Trigger | Table | Function | Observed side effect |
|---|---|---|---|
| `sync_pre_order_after_freight_load_status` | `freight_loads` | `sync_pre_order_with_freight_load()` | Cancelling a freight load changes an accepted pre-order to cancelled. |
| `trg_complete_pre_order_after_buyer_receipt` | `freight_loads` | `complete_pre_order_after_buyer_receipt()` | Buyer receipt changes an accepted pre-order to completed. It checks delivery evidence and paid status first. |
| `trg_release_marketplace_allocations_after_buyer_receipt` | `freight_loads` | `release_marketplace_allocations_after_buyer_receipt()` | Buyer receipt changes blocked payment allocations to available and calls freight settlement creation. It checks pre-order paid status and evidence. |
| `cancel_freight_load_after_pre_order_cancellation` | `pre_orders` | `cancel_freight_load_for_cancelled_pre_order()` | Cancelling/rejecting an accepted pre-order cancels its freight load and pending payment intents/attempts. |
| `create_freight_load_after_pre_order_acceptance` | `pre_orders` | `create_freight_load_for_accepted_pre_order()` | Commercial acceptance automatically creates a freight load. |

## Financial settlement risk requiring correction

`create_freight_settlement_if_ready(uuid)` checks delivery, supplier handover, driver pickup, driver delivery and buyer receipt. It attempts to use a successful order-payment financial snapshot. However, when no snapshot exists, it falls back to the freight load offered price (or driver offered price), applies an 8% commission, and creates a settlement. This fallback is not acceptable for the current AgriLink financial invariant: no payout/settlement without confirmed bank credit and a validated financial snapshot.

The release trigger also performs both allocation release and freight settlement as a side effect of the logistics receipt timestamp. These operations must become explicit, separately authorized, idempotent financial commands.

## Required target behaviour

1. Freight status changes must not mutate the commercial pre-order status.
2. Commercial cancellation/rejection must not automatically cancel freight or payment intents. Explicit cancellation commands must check the state of each domain and record independent outcomes.
3. Buyer receipt must update only the logistics/receipt domain. It must not complete the commercial order or release allocations.
4. Commercial acceptance must not implicitly create a freight load. Freight creation must be an explicit, idempotent dispatch command after acceptance.
5. Financial allocation/release and payout must require an independently verified bank-credit event, immutable financial snapshot, validated delivery evidence, buyer receipt and reconciliation. Missing snapshots must fail closed; no percentage/price fallback.
6. Preserve email, notification, audit and reservation/stock behaviours while replacing the cross-domain triggers. Do not drop triggers until their required user-facing workflows have explicit replacements.

## Migration and rollout gates

- Inspect every frontend/RPC callsite for acceptance, cancellation, dispatch, receipt, allocation and payout before changing trigger behaviour.
- Add SQL regression tests proving each domain transition leaves the other two unchanged.
- Add idempotency, row locking, actor authorization and audit/outbox records to explicit commands.
- Verify the clean replay workflow and content-based remote migration ledger reconciliation.
- Do not use `db push`, migration repair, or production DDL until the migration chain is reconciled and a separately approved rollout plan exists.

## Production safety status

Only catalog reads were performed for this audit. No production rows, schema objects, migration ledger entries, payment providers, beneficiaries or payout records were changed.

## Existing regression tests that encode the old coupling

The current test suite is not yet aligned with the target domain separation:

- `supabase/tests/buyer_receipt_gated_preorder_completion.test.sql` explicitly requires the receipt trigger to complete the pre-order.
- `supabase/tests/purchase_delivery_evidence.test.sql` asserts that buyer receipt changes the pre-order status to `completed`.
- `supabase/tests/marketplace_payment_allocations.test.sql` requires the buyer-receipt trigger to release blocked allocations.

These tests currently validate the legacy coupling rather than the required three-domain contract. Replace their assertions with independent-domain invariants before removing those triggers. Keep the existing delivery evidence, authorization, idempotency, and event-history assertions; only the cross-domain side effects should change.
