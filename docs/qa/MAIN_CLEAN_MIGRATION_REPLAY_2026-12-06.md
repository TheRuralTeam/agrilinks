# Main clean migration replay — 2026-12-06

## Purpose

Run the repository's clean Supabase migration replay against the exact current `main` tree after the 2026-12-05 finance integration. This is a disposable CI database only; it does not connect to or modify the production Supabase project.

## Scope

- Start an isolated Supabase stack in GitHub Actions.
- Apply every migration from an empty database with `supabase db reset`.
- Verify the resulting local migration ledger and service status.
- Record the exact CI result before changing the task status.

## What this proves

A passing run proves that the checked-in migration chain can rebuild a clean local database under the CI environment. It does not prove that the production migration ledger is reconciled, that a production-schema upgrade is safe, or that a production backup can be restored.

## Production safeguards

- No production `db push`, migration repair, DDL, or ledger edits.
- No production data export or backup is performed by this workflow.
- No synthetic payments, beneficiaries, allocations, or payouts are created in production.

## Result

Pending GitHub Actions run for this pull request.
