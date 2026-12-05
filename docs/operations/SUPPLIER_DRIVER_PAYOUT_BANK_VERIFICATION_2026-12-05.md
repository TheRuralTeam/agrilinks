# Supplier and driver payout bank details

Date: 2026-12-05
Branch: `refactor/database-state-isolation-20261204`

## Purpose

Collect the supplier's or driver's own bank destination in the authenticated profile, then verify it before any manual payout. This is a payout destination, not an AgriLink marketplace receiving account and not a buyer payment method.

## User flow

1. A signed-in `agricultor` or `motorista` opens Profile → **Dados bancários**.
2. The user submits bank name, account holder, and one bank identifier:
   - IBAN (validated with the ISO 13616 mod-97 checksum),
   - Angola NIB (21 digits), or
   - account number (with bank name).
3. BIC/SWIFT and branch are optional.
4. The submission is pending. The profile displays only the masked identifier and review status.
5. The finance admin queue displays full details only through an RPC guarded by `assert_payment_admin()`.
6. The finance admin verifies or rejects the destination. Approval is blocked until the AgriLink profile itself is verified.
7. The finance admin can inspect pending and verified destinations separately. Rejection and deactivation require a reason; only a verified destination can be disabled.
8. A destination cannot be disabled while a payout is processing. Once safely disabled, the owner can submit a replacement, which returns to pending review. Existing blocked payouts are not silently reactivated.

## Data protection

- Raw bank coordinates live only in `private.marketplace_payout_beneficiary_details`, outside the exposed public API schema.
- The `private` schema and table have no grants for `anon`, `authenticated`, or `service_role`; access is through SECURITY DEFINER RPCs only.
- The public beneficiary row contains a masked label, owner, status and audit metadata, not the raw account identifier.
- The owner submission RPC derives the owner from `auth.uid()`; it accepts no caller-supplied user ID.
- Only finance admins can call `admin_list_marketplace_payout_beneficiaries` to see full bank details.
- Submission, verification, rejection and disable operations are written to `marketplace_payout_audit`; raw account coordinates are not copied into audit metadata.
- The existing one-verified-destination-per-user partial unique index remains in force.

## Financial safeguards

A verified bank destination does not itself create a payout or mark a payout paid. Payout intents remain governed by the marketplace financial state machine. Bank-credit reconciliation and delivery release are separate controls. No bank transfer is executed by this profile form.

## Validation

The isolated PostgreSQL tests cover:
- Supplier IBAN submission and checksum rejection.
- Driver NIB submission.
- Rejection of non-supplier/non-driver account types.
- No direct API-role access to private bank coordinates.
- Finance-admin-only retrieval and verification.
- Blocking payout beneficiary verification while the user profile is unverified.
- Requiring a reason to disable a verified destination.
- Preventing deactivation while a payout is processing.
- Retention of a disabled destination and creation of a new pending replacement.
- Append-only submission and review audit events.

The migration and tests are branch-only until clean replay and CI pass, and production application is separately approved.
