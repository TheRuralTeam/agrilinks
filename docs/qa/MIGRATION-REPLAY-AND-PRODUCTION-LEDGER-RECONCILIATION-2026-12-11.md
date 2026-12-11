# AgriLink — migration replay and production ledger reconciliation

**Audit date:** 2026-12-11  
**Repository:** `TheRuralTeam/agrilinks`  
**Supabase project:** `oqcrfqtlfqwrxxmsjpaf`  
**Scope:** read-only production inspection and isolated replay diagnosis

## Executive result

The migration chain is not yet certified for a clean rebuild or for production-ledger reconciliation. Do not run `supabase migration repair`, bulk-mark versions as applied, or replay historical SQL against production to make the counts match.

The audit compared 264 SQL migration files in the repository with 249 versions in the hosted migration ledger. A raw exact-timestamp comparison reports many apparent missing/orphan versions, but that is not proof of missing schema changes: the repository contains historical filename timestamps that differ from the remote ledger's version values, including one-to-three-second offsets and renamed descriptive suffixes. A prior focused reconciliation documented 63/63 exact lexical matches for one recovered subset and separately recorded five historical pairs with meaningful differences. Continue that content-based mapping; do not normalize by timestamp alone.

## Confirmed replay failure and its scope

The clean replay run associated with commit `e829b04918818c84ccc38d1e63e1ab6fb7d87b8c` failed while starting the isolated Supabase stack and applying:

`20261006234000_marketplace_reservation_lifecycle.sql`

PostgreSQL reported:

```text
ERROR: column "stock_reserved" does not exist
CREATE INDEX ... WHERE status = 'pending' AND stock_reserved = true
```

At that tested commit, the migration added `reservation_expires_at`, `unit_price` and `idempotency_key` to `pre_orders`, but did not add `stock_reserved` before using it in the partial index and reservation functions.

The current `main` version of that migration now includes:

```sql
ADD COLUMN IF NOT EXISTS stock_reserved boolean NOT NULL DEFAULT false
```

This is a material source difference between the historical failed replay commit and current `main`. The correct next action is a new clean replay against current `main` (or a PR based on current `main`), not an edit to the hosted migration ledger. If replay progresses, capture the next first failure and repair only that root cause.

## Current CI failure

Latest inspected `main` CI run: `48271048946`.

- Marketplace SQL integration tests: passed.
- npm audit: passed.
- Deno checks: passed.
- Migration filename audit: passed (264 files, zero duplicate versions, zero invalid names, zero empty files).
- ESLint: passed.
- Strict TypeScript: failed in `src/pages/AdminBankAccounts.tsx`.

Root cause: the UI's `CustodyRecord` required `custody_principal_legal_name`, while `admin_list_payment_recipient_custody()` returns the normalized represented principal/partner value under `custody_partner_name`. The UI type and read path have been aligned on an isolated branch; CI must confirm the fix.

The previous PR #118 addressed a separate Lucide icon type issue and is not the current TypeScript repair.

## Hosted payment-state snapshot (read-only)

The inspected production database returned:
- 2 pending rows in `marketplace_payout_beneficiaries`.
- 0 rows in `authorized_payment_reconciliations`.
- 4 payment recipient rows; none was active with both ordinary recipient verification and institutional custody verification.
- Payment institution catalogue rows exist for bank, mobile-money and payment-provider categories.

These counts do not prove any real funds were received. Do not activate recipients, create synthetic financial ledger entries, or release payouts as a substitute for bank confirmation.

## Reconciliation method

For every remote version:
1. Match the repository SQL file to the ledger version using version, descriptive name, and statement content.
2. Compare the full ordered SQL statement array from the remote ledger with the file content; normalize only transport-level formatting when the comparison process is explicitly defined.
3. Record exact matches, filename-only mismatches, semantic differences, remote-only versions and file-only versions separately.
4. For semantic differences, inspect current catalog definitions, the migration's historical context and downstream dependencies.
5. Reconstruct missing baselines only from documented catalog evidence; label reconstructed SQL as reconstructed, not original historical DDL.
6. Replay the exact candidate tree from an empty local Supabase database and verify the resulting local ledger.
7. Separately compare the resulting schema and critical function definitions with production using read-only queries.

## Production safety gates

Do not:
- run `db push` as a migration-reconciliation shortcut;
- bulk repair the hosted ledger;
- re-run already-applied historical DDL;
- delete or rewrite production data;
- enable a payment recipient or provider based only on UI state;
- treat buyer-uploaded proof as independently confirmed bank credit;
- release supplier, driver or platform allocations without reconciliation and evidence-backed delivery.

## Acceptance criteria

- [ ] Current-main clean replay completes from an empty local database.
- [ ] Post-replay migration ledger matches the files in the tested tree.
- [ ] Every remote/file mismatch has a documented content-based classification.
- [ ] Production schema comparison finds no unexplained drift in payment, custody, beneficiary, delivery and allocation objects.
- [ ] Strict TypeScript, lint, unit tests, SQL integration tests and build pass on the same commit.
- [ ] Beneficiary and institutional custody verification are independently completed.
- [ ] A real bank-credit reconciliation is recorded using the bank's independent evidence.
- [ ] Buyer → supplier → driver → delivery → allocation path is tested with controlled authenticated profiles.
- [ ] No allocation is released before both financial and logistics gates pass.

## Current disposition

**Status: in progress; production financial release remains blocked.** The current source tree contains a fix for the historical `stock_reserved` replay blocker and a targeted UI type repair. A fresh CI and clean replay on the new branch are required before considering merge. Hosted migration history and financial data remain untouched.
