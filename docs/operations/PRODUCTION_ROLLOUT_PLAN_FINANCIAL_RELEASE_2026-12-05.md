# Production rollout plan — financial release and payout bank details

Date: 2026-12-05  
Repository: `TheRuralTeam/agrilinks`  
Branch: `refactor/database-state-isolation-20261204`  
Reviewed branch commit: `3d64f5755f976bcc3150416c2139c8edfe6ce23e`  
Production Supabase project: `oqcrfqtlfqwrxxmsjpaf`

## Decision

**Prepared for review only — not approved or applied to production.**

The only candidate for a narrowly scoped production correction is:

`supabase/migrations/20261205100100_secure_marketplace_release_and_payout_bank_details.sql`

Do not run `supabase db push`, `migration repair`, or replay all branch migrations against production. The branch and production ledgers are not aligned sufficiently for a bulk push.

## Current production snapshot (read-only, 2026-12-05)

- Migration ledger: 242 rows; latest version `20261203195752`.
- Legacy freight-load triggers still installed: 3.
- Explicit `admin_release_marketplace_allocations_after_delivery(uuid)`: absent.
- Pending/processing payment intents: 0.
- Payment allocations: 0.
- Marketplace payouts: 0.
- Marketplace payout beneficiaries: 0.
- The three legacy trigger functions have only their corresponding freight-load trigger dependencies in the PostgreSQL dependency catalog.
- The production schema already contains every column/table dependency used by the release RPC and payout-beneficiary flow, including independent reconciliation, immutable financial snapshots, delivery evidence, payout beneficiaries, payout audit, and payout records.
- The `private` schema and private bank-detail table do not yet exist; the candidate migration creates them.
- No production object or row was changed during these checks.

The zero financial-row counts are a point-in-time observation, not a guarantee that traffic remains stopped. Re-run all preflight checks immediately before any approved change.

## What the candidate migration changes

1. Removes the three unsafe freight-load triggers that couple buyer receipt/logistics to financial release or commercial completion.
2. Drops their now-unreferenced legacy trigger functions.
3. Installs the explicit admin release RPC, requiring:
   - payment-admin authorization;
   - paid linked order and immutable payment snapshot;
   - independent bank-credit reconciliation;
   - a bank-credit reviewer different from the releasing administrator;
   - supplier handover, driver pickup/delivery, buyer receipt, and driver delivery evidence;
   - exactly three matching allocations (supplier, driver, platform fee);
   - idempotent release and audit entries.
4. Revalidates the bank-credit reconciliation against the payment intent and immutable snapshot (buyer, amount, currency, recipient, buyer transfer reference, credit timestamp and evidence).
5. Validates each of the three allocations against the immutable split: supplier recipient/net amount, driver recipient/net amount, and combined platform commission; also validates order and currency.
6. Creates private storage for supplier/driver payout bank coordinates.
7. Adds owner submission/status RPCs and finance-admin list/review RPCs, with pending/verified filters in the admin UI.
8. Requires a reason for rejection/deactivation, restricts beneficiary state transitions, and prevents deactivation while a payout is processing.
9. Requires the user's AgriLink profile to be verified before a bank destination can be approved.
10. Keeps raw bank identifiers out of the public profile and audit metadata.

A verified payout destination does not itself execute a transfer, mark a payout paid, or replace bank-credit reconciliation.

## Preflight — all required before applying

- [ ] Obtain explicit production-change approval for this exact migration and change window.
- [ ] Confirm a recent restorable database backup/PITR point and document the recovery owner.
- [ ] Pause marketplace checkout/payment-intent creation and any allocation-producing workflow for the change window.
- [ ] Re-run the read-only counts above; investigate any non-zero pending/processing intents, allocations, payouts, or beneficiary rows before proceeding.
- [ ] Re-run the production ledger check; confirm the target migration version `20261205100100` is not already recorded.
- [ ] Re-run the prerequisite catalog checks for all tables, columns, constraints, trigger names, and function signatures.
- [ ] Confirm the three legacy triggers still exist and the new release RPC is still absent.
- [ ] Confirm the exact migration file content at the reviewed branch commit; do not paste a modified or truncated copy.
- [ ] Confirm the application release that consumes the new profile/admin RPCs is coordinated separately and has its own CI/preview approval.

## Application method — only after approval

Apply only the exact migration above through the Supabase migration-application mechanism, with migration name:

`secure_marketplace_release_and_payout_bank_details`

Do not use `db push`: it may attempt to apply unrelated branch-only migrations. Do not manually edit the remote migration ledger. Do not use `migration repair` to hide missing or divergent SQL history.

The migration is transactional. If it fails before commit, verify that the transaction rolled back and that the old triggers/functions remain intact; do not retry until the failure is understood.

## Post-apply verification

Run read-only checks and retain their output as the change evidence:

- [ ] Ledger contains version `20261205100100` exactly once.
- [ ] All three legacy triggers are absent.
- [ ] All three legacy trigger functions are absent.
- [ ] The explicit release RPC exists, is SECURITY DEFINER with an empty search path, and calls the payment-admin guard.
- [ ] `anon` and `public` do not have EXECUTE on the release/admin RPCs; authenticated calls remain subject to the internal admin guard.
- [ ] Private schema/table RLS and grants prevent direct reads by `anon`, `authenticated`, and `service_role`; access is only through the guarded RPCs.
- [ ] Owner payout-bank RPCs are executable by authenticated users only and derive the owner from `auth.uid()`.
- [ ] Admin payout-bank review/list RPCs are executable by authenticated callers only and enforce `assert_payment_admin()`.
- [ ] No production bank coordinates, test beneficiaries, payments, allocations, or payouts were inserted as part of verification.
- [ ] Marketplace payment initiation remains paused until the application deployment and end-to-end operational checks are separately approved.

The latest SQL regression rerun passed on branch checkout 3d64f5755f976bcc3150416c2139c8edfe6ce23e (GitHub job 145629202640, workflow run 47505409976). It includes negative assertions for mismatched bank-credit amount, wrong seller allocation recipient/amount, missing deactivation reason, and an in-progress payout. The latest TypeScript/build job in that rerun also passed. A disposable production-schema rehearsal runner is now prepared at `scripts/rehearse-production-schema-upgrade.sh`. It requires `AGRILINK_PRODUCTION_READONLY_DB_URL` from a dedicated read-only database role, creates a separate local Supabase stack, dumps schema only, applies the candidate migration locally and verifies post-migration invariants. It has not yet been executed because the read-only connection secret is not configured in this session. No production data or schema dump is committed.

The clean replay also passed on branch checkout 3d91134b517c079ce479b0868414cb29e8d96cb4 (GitHub run 47503110968, job 145630085039), including empty-database migration replay, ledger verification, user-connection privacy, P2P beneficiary archive controls, and messaging RPC authorization. The replay used the same migration and application source as the SQL/build validation; the intervening commit only updated operational documentation and a migration comment.

Behavioral release, beneficiary, and payout tests must run on an isolated database with synthetic identities and account data. Do not create synthetic bank or payment records in production.

## Rollback and recovery

- **Before transaction commit:** a failed migration should roll back atomically. Verify catalog state and ledger state before any retry.
- **After successful commit:** do not restore the three unsafe triggers. A code defect must be corrected with a new forward-only migration. Keep payment initiation paused while the correction is reviewed and applied.
- Restore from backup/PITR only under the incident recovery process and explicit incident authorization; restoring the database is not the default response to an application-layer issue.

## Remaining blockers — separate from this migration

- Full migration history reconciliation remains incomplete: 17 same-version SQL divergences, 104 production versions without same-version branch files, and 141 branch-only versions.
- Alias/consolidation mapping must be completed before any bulk migration deployment or a claim that branch and production histories are fully reconciled.
- The branch's clean empty-database replay passed in GitHub Actions run `47503110968`; that is not a production-upgrade rehearsal.
- PSP adapters and provider credentials/webhook verification are not established for marketplace checkout. Do not activate Multicaixa Express, Unitel Money, or any other provider as part of this database change.
- Frontend changes, branch merge, and Vercel deployment are separate approvals.

## Approval record

- Production application approved: **No**
- Production migration applied: **No**
- Production ledger modified: **No**
- Production financial traffic enabled by this plan: **No**


## Reconciliação detalhada — 2026-12-05

A comparação completa entre a árvore local e os 242 registos do ledger confirmou **121 conteúdos equivalentes na mesma versão, 17 divergências, 37 aliases exactos por conteúdo, 67 versões remotas sem fonte SQL local exacta e 104 ficheiros locais sem correspondência remota exacta**. A listagem completa, os mapas de alias, os detalhes das divergências e o estado do esquema de produção estão em [PRODUCTION_MIGRATION_LEDGER_DEEP_RECONCILIATION_2026-12-05.md](PRODUCTION_MIGRATION_LEDGER_DEEP_RECONCILIATION_2026-12-05.md). O ensaio de upgrade sobre snapshot de produção continua bloqueado; o replay limpo não o substitui.
