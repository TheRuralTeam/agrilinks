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

## Result — 2026-12-08

The audit branch clean replay was validated twice on commit `0363fe88829fbe93b82ea17ee320247348258fcc`:

- [Replay #873](https://github.com/TheRuralTeam/agrilinks/actions/runs/48033951308): success.
- [Replay #874](https://github.com/TheRuralTeam/agrilinks/actions/runs/48033964077): success.
- [CI #2521](https://github.com/TheRuralTeam/agrilinks/actions/runs/48033951291): build and marketplace SQL integration tests passed.
- [CI #2522](https://github.com/TheRuralTeam/agrilinks/actions/runs/48033964526): build and marketplace SQL integration tests passed.

Both replay runs executed the clean database rebuild job and completed successfully. This validates migration replay from an empty disposable database under CI. It does **not** certify full schema equivalence with production, production rollout safety, financial/logistics E2E, or a recoverable production backup.

The Vercel status for this commit is currently failed due to the daily deployment rate limit (`api-deployments-free-per-day`). No production deployment is confirmed.

PR #107 remains a draft pending review of its 40-file scope, reconciliation of legacy baselines, and synchronization with the current `main` branch (6 commits ahead of the merge base). No production migration or merge was performed.
