# P2P onboarding/live-payment gate split — 2026-12-15

## Problem confirmed in production
The P2P beneficiary page used `is_p2p_manual_bank_enabled()` as a page-wide feature gate. The same gate was also checked by application insert/update triggers, beneficiary approval, bank-account submission and bank-account verification. Production had this gate disabled, so candidates could not complete onboarding even though no live orders existed.

## Consolidated correction
- Adds `onboarding_enabled` to the singleton P2P configuration (enabled for candidate onboarding).
- Adds `is_p2p_beneficiary_onboarding_enabled()` and switches only onboarding/KYC functions and triggers to that gate.
- Updates the web client to use the onboarding gate for the beneficiary workspace.
- Keeps `is_p2p_manual_bank_enabled()` as the independent live-payment gate.
- Keeps `create_p2p_order(uuid,text)` revoked from authenticated and anon.
- Does not fabricate candidate consent, KYC evidence, beneficiary approval, bank-account verification, bank credit or reconciliation.

## Expected production behaviour after migration + one web release
Candidates can open the P2P workspace, submit/confirm an application, and continue through independent review. Once approved, they can submit bank-account details for independent verification. Admin verification still requires evidence and separation from the beneficiary.

Buyers cannot create P2P payment orders while the live-payment gate remains closed. No real payment, settlement or payout is enabled by this correction.

## Release gates
1. Apply this single forward migration to Supabase after review.
2. Run `p2p_onboarding_live_gate.test.sql`.
3. Verify the two invited applications can be opened and consented by their respective users.
4. Verify admin review and pending bank-account submission/review with test identities.
5. Confirm `create_p2p_order` remains non-executable for authenticated/anon.
6. Merge/publish the consolidated web change once CI passes; avoid intermediate Vercel deployments.
