# AgriLink repository ecosystem audit

Date: 2026-12-04
Scope: repositories visible to the linked GitHub connection under `TheRuralTeam`, plus public engineering references.
Status: initial inventory and targeted source audit; not a certification of every file in every repository.

## 1. Scope and access limits

- Inventoried 18 repositories returned by the linked GitHub connection.
- Retrieved recursive Git trees for all 18. Four repositories were empty; the `AG_Global` tree was truncated by GitHub because it contains more than 43,000 entries.
- Performed targeted file/code review on the canonical web repository, mobile repository, dashboard, and selected historical clones.
- GitLab namespace discovery returned no connected namespaces. Bitbucket namespace discovery also returned none. No GitLab/Bitbucket project contents were available to inspect in this session. Do not interpret this as proof that no such repositories exist.
- A full content-level review of all files in all repositories remains open. This report records evidence-backed findings, not a claim that every line has been audited.

## 2. GitHub inventory

| Repository | Recursive tree entries | Initial classification |
|---|---:|---|
| `TheRuralTeam/agrilinks` | 801 | Canonical web application and current migration source for this audit |
| `TheRuralTeam/mobileagri` | 233 | Current Expo mobile application |
| `TheRuralTeam/agrilink-dashboard` | 69 | Separate administrative/BI dashboard |
| `TheRuralTeam/agrilinks-e4e411ee` | 261 | Historical/parallel web copy; contains the same hard-coded root-account migrations |
| `TheRuralTeam/agrilinksLast` | 254 | Historical/parallel web copy; contains the same hard-coded root-account migrations |
| `TheRuralTeam/agrilinker` | 155 | Parallel web copy; needs ownership/canonical-purpose confirmation |
| `TheRuralTeam/agrilink-drive-connect` | 130 | Separate integration/prototype |
| `TheRuralTeam/investor-agro-story` | 130 | Investor/story prototype |
| `TheRuralTeam/AG_Global` | 43,933 returned; truncated | Legacy/aggregate code archive; 43,760 returned paths are under `node_modules/` |
| `TheRuralTeam/mobile` | 69 | Minimal/older Expo application; not equivalent to `mobileagri` |
| `TheRuralTeam/Agrilink` | 27 | Small Supabase-only repository |
| `TheRuralTeam/demo-repository` | 7 | Demo/starter repository |
| `TheRuralTeam/Workers` | 1 | README-only at inspected branch |
| `TheRuralTeam/dashassistent` | 1 | README-only at inspected branch |
| `TheRuralTeam/Argv` | empty | No Git tree |
| `TheRuralTeam/agrilink.app` | empty | No Git tree |
| `TheRuralTeam/Backend` | empty | No Git tree |
| `TheRuralTeam/produtor` | empty | No Git tree |

### Repository hygiene and source-of-truth decisions

1. Treat `agrilinks` as the canonical web/database migration source for this work. Do not merge or execute migrations from historical clones until their history and ownership are reconciled.
2. Treat `mobileagri` as the current mobile candidate, but do not use its partial migration directory as a database deployment source.
3. `mobileagri` contains 12 Supabase SQL migrations but no `supabase/config.toml`; its README describes manual application of selected migrations. This is not a complete replayable database project.
4. `AG_Global` has 43,760 tracked tree paths under `node_modules/` in the returned (truncated) tree. Its `Produtor_Main/.gitignore` ignores `node_modules/`, but that does not remove already tracked dependency files under other paths. This repository needs a controlled archive/cleanup decision, not an unreviewed mass deletion.
5. The separate `mobile` repository is on an older dependency baseline than `mobileagri`; `AG_Global/Produtor_Main` is older still (Expo SDK 51 / React Native 0.74). Do not combine their app trees by copying folders.

## 3. Migration replay blocker and local corrections

The clean Supabase replay advanced through the notifications and conversations baselines. The next failure was migration `20251229091713_1618a93c-efd7-4d88-853c-c513f27ba224.sql`, which inserted a hard-coded UUID into `user_roles` even when that user did not exist in the empty database.

Read-only production ledger queries returned no rows for versions:
- `20251229091713`
- `20251229092141`
- `20251229092945`

Therefore these unapplied local migrations were made replay-safe on this branch:
- `20251229091713`: role assignment now selects from `public.users`; absent optional account means no inserted role.
- `20251229092141`: administrative permissions now select from the existing user row and cross-join the intended permission set; absent account means no permissions are inserted.
- `20251229092945`: optional super-root promotion is an update (safe when no row exists); `is_super_root` now pins an empty search path and schema-qualifies references.

The same hard-coded root UUID still appears in the historical clones `agrilinksLast` and `agrilinks-e4e411ee`. Those copies were not modified. Their migration histories must not be merged into the canonical chain without content reconciliation.

The next replay passed those three migrations and then failed at `20260904000000_public_views_neutral_policy.sql`: it referenced `users.display_name`, `users.bio` and `users.description`, which do not exist in the production schema. The production ledger does not contain version `20260904000000`. The migration was corrected to match the verified production `users_public` columns and to mark the `products_public` view `security_invoker = true`. Correction commit: `87df08d5e5e7dc62a0b2be148c9af86ccb172765`. A new clean replay is required; do not claim replay success until the complete chain passes.

## 4. Cross-platform contract findings

### Freight tracking contract drift

The mobile repository uses:
- `freight_tracking_locations`
- `update_freight_tracking_location`
- `freight_load_events`
- background Expo TaskManager updates

The web repository has a different tracking model in its operational UI and service layer:
- `freight_load_locations`
- `record_freight_load_location` / batch location recording
- location history and accuracy/speed/heading fields

These are not interchangeable names or payloads. A single canonical tracking contract is required before web/mobile integration: load ID, actor/driver ID, capture timestamp, server receipt timestamp, accuracy, optional speed/heading, sequence/idempotency key, source (foreground/background), and permission/consent state.

### Mobile delivery parity

The open mobile PR #1 (`fix/freight-state-machine-parity-20261204`) is 11 commits ahead of mobile `main`, 0 behind, and remains draft. It adds:
- a dedicated delivery-evidence modal,
- recipient name, photo, signature image and GPS evidence,
- call to `submit_freight_delivery_evidence`,
- supplier handover via `confirm_supplier_handover`,
- a targeted mobile CI workflow.

Its targeted TypeScript and freight-file ESLint job passed in run `47228223553`. The separate full-repository lint advisory failed and is configured `continue-on-error: true`; the workflow can therefore be green while repository-wide lint remains red. The log includes 153 ESLint errors and 41 warnings, including React ref access during render in `src/components/ui.tsx`. Expo dependency compatibility was skipped after the lint step failed.

Remaining mobile issues found:
- Background location task sends RPCs immediately and logs failures; there is no durable offline location queue/replay mechanism.
- No `NetInfo` dependency or explicit connectivity queue was found in the mobile dependency/source scan.
- Tracking UI still reads legacy `freight_settlements`. This is a freight-only settlement record, not proof of the complete order financial allocation.
- Mobile PR's tracking view must not describe that legacy settlement as the full marketplace financial ledger.
- Buyer-facing tracking needs a stale-position state (last update time + freshness threshold), not only a coordinate display.
- Evidence flow currently selects an image for the recipient signature; it is not a native signature-capture pad. Product/legal wording must accurately describe the evidence collected.
- The mobile package has no automated `test` script. Current PR CI covers type-check and lint of changed freight files, not mobile end-to-end flows.

Do not merge mobile PR #1 until it is tested against the canonical web/database RPC contract and the legacy settlement presentation is removed or replaced with the authoritative allocation view.

## 5. Web quality and CI findings

- Web `package.json` includes Vite build, ESLint, strict TypeScript, Vitest, and a migration filename audit.
- The web repository currently has 32 Vitest test/spec files and 14 SQL files under `supabase/tests/`.
- No Playwright/Cypress browser E2E suite was found in the canonical web tree.
- `.github/workflows/supabase-clean-migration-replay.yml` performs a local Supabase reset and migration replay, but does not run the full SQL suite.
- Existing marketplace SQL tests assert that buyer receipt completes the commercial pre-order and releases blocked allocations. These assertions encode the legacy cross-domain coupling and must be rewritten before the tests can certify the approved three-state model.
- The general CI workflow previously ran only on `main` and `audit/**`; it did not run on pushes to `refactor/**` or PRs targeting audit branches. This branch now extends those triggers to include `refactor/**` pushes and `audit/**` PR targets. The resulting CI run is pending.
- Do not mark release-ready based only on a clean replay or TypeScript build. Required gates include SQL behavior tests, RLS negative tests, browser E2E, mobile E2E and provider sandbox tests.

## 6. Engineering references to adapt, not copy blindly

- Supabase RLS guidance: grants and policies must both be least-privilege; test CRUD allow/deny cases for anonymous, authenticated, owner, participant and admin identities; pin `search_path` on SECURITY DEFINER functions.
- Supabase database testing: use `supabase test db` / pgTAP against the local isolated stack after migrations replay successfully.
- Reference ledger `Arjun-B-J/payments-ledger`: useful examples for double-entry ledger invariants, two-phase transfers, idempotency, reconciliation and fault-injection tests.
- Reference ledger `mkmbhs/ledger`: useful examples for sorted row-lock ordering, unique idempotency keys, deferred balance constraints and property-based concurrency tests.
- Reference workflows `urazaev/idempotent-payment-workflows`: useful examples for idempotent event handling, lifecycle guards and competing payment/cancellation races.
- `unitautogen/rlsautotest` is a beta RLS test generator. Evaluate only against a disposable clone; never point its data-probing mode at production.

References:
- https://supabase.com/docs/guides/database/postgres/row-level-security
- https://supabase.com/docs/guides/local-development/testing/overview
- https://supabase.com/docs/reference/cli/supabase-test
- https://github.com/Arjun-B-J/payments-ledger
- https://github.com/mkmbhs/ledger
- https://github.com/urazaev/idempotent-payment-workflows
- https://github.com/unitautogen/rlsautotest

## 7. Required release gates

1. Complete clean migration replay on the current branch.
2. Content-based reconciliation of every local migration against the production ledger; no ledger repair by guesswork.
3. Replace implicit cross-domain triggers with explicit authorised commands/outbox orchestration; keep commercial, financial and logistics states independent.
4. Rewrite SQL tests to assert those boundaries and include rollback, duplicate webhook, concurrent confirmation and failed payout cases.
5. Add RLS allow/deny tests for all exposed tables, RPCs, storage buckets and participant roles.
6. Establish a canonical web/mobile tracking API and offline queue with bounded retries, idempotent event IDs, stale GPS handling and battery-conscious sampling.
7. Add browser E2E for sign-up, product publication, pre-order receipt/response, payment proof vs bank confirmation, freight handover, driver tracking, delivery evidence, buyer receipt and payout eligibility.
8. Run mobile E2E on Android using synthetic users and sandbox data.
9. Validate P2P and payment provider integration only with documented provider contracts and sandbox credentials.
10. Only after all gates pass, prepare a separately approved production deployment plan.

## 8. Safety boundary

This audit and the current branch changes are limited to GitHub source files and read-only production catalog/ledger queries. No production schema/data was changed, no real payment was initiated, no beneficiary/provider was activated, and no deployment or merge to `main` was performed.


### Additional replay finding

The `users_public` view currently exists in production with the restricted field list `id, full_name, avatar_url, user_type, agent_code, province_id, municipality_id, created_at`. The clean-replay migration had drifted from that real shape and referenced non-existent columns. The canonical migration now follows the verified public view shape; this was not applied to production.


## 9. Shared Supabase project configuration risk

Read-only inspection of `supabase/config.toml` found four separate web repositories pointing to the same production project ref `oqcrfqtlfqwrxxmsjpaf`:
- `agrilinks`: 239 migrations on `main` at inventory time.
- `agrilinksLast`: 44 migrations.
- `agrilinks-e4e411ee`: 47 migrations.
- `agrilinker`: 13 migrations.

The historical copies contain partial/outdated migration chains; two still contain hard-coded root-account UUID seed statements. These repositories must be marked read-only/archive candidates for database operations. Do not run `supabase db push`, `migration repair` or deployment scripts from them. A single canonical migration source and one controlled release pipeline are required.

Other inspected repositories use separate Supabase project refs:
- `agrilink-drive-connect`: `zwwajtzrdmeectgxbctg`.
- `investor-agro-story`: `dtyvechlpejgjkceocnj`.

These are separate environments and must not be assumed to be the AgriLink production database.

## 10. Additional auth migration finding and test

The clean replay then reached `20260904010000_auth_signup_login_hardening.sql` and failed because it attempted to change `sync_user_email_verified(uuid)` from its existing boolean return type to void. The production ledger does not contain migration version `20260904010000`; production catalog inspection confirms the function returns boolean.

The same unapplied migration trusted a client-supplied `referred_by_agent_id` UUID and reused the full signup handler on email confirmation, which could create duplicate `USER_CREATED` audit events. It was rewritten locally to:
- preserve the boolean RPC contract;
- verify `auth.users.email_confirmed_at` before marking the profile verified;
- derive agent attribution only from a valid referral code, never a client UUID;
- use a dedicated email-confirmation trigger that only updates the verification flag;
- revoke direct client execution of trigger-only functions and pin the SECURITY DEFINER search path.

Added isolated SQL fixture and assertions for referral spoofing, duplicate audit prevention, email-confirmation synchronization, RPC signature and grants. Added the test to the PostgreSQL CI job. The new test has not yet completed in CI.

## 11. Current CI security gate

The first full web CI run after enabling `refactor/**` failed at `npm audit --audit-level=low`, before lint, strict TypeScript, Vitest and production build could run. The independent marketplace SQL fixture job passed, but its current assertions still encode the legacy buyer-receipt cross-domain behavior described above.

The audit reported one high-severity DOMPurify vulnerability: locked version `3.4.18`, affected by `GHSA-hrxw-jjj6-2g2j`. The package's current release line is `3.5.1`; dependency update and full regression checks are still required. Do not bypass the audit step or mark the build green by lowering the audit threshold.

The latest auth/replay CI runs for the corrected migration are pending. Track the newest run for the current branch head, not earlier runs that were cancelled by subsequent commits.


## 12. Verified CI results and remaining replay

Full web CI run `47247134389` on commit `ef758affb36c5ff3d145a5e1a45eacca261fcf8a` completed successfully:
- strict TypeScript and ESLint passed;
- 31 Vitest files passed, 138 tests passed, 0 failed;
- production Vite build passed;
- npm audit reported 0 vulnerabilities in that run;
- marketplace PostgreSQL fixture job passed;
- new isolated auth fixture passed, including anonymous-call rejection and the simulated legacy RPC override.

The earlier one-high DOMPurify audit report did not recur in this later CI run. The compatible remediation workflow found no lockfile changes to apply; no dependency version was changed. Keep the audit gate enabled.

After discovering that the already-applied `20260917170000_auth_rpc_hardening` migration overwrites the stronger email verification function, a new forward migration `20261204130000_harden_email_verification_truth_source.sql` was added. The isolated auth test now simulates the legacy override before applying this forward migration. Its new CI run is pending.

The latest clean replay for the preceding branch head was still running when the forward migration was added. It is not a final green replay. Wait for the new current-head replay and all CI jobs before certification.


## 13. Remove privileged identity data from schema migrations

A read-only production check confirmed the designated root account already has `is_root_admin=true`, `is_super_root=true`, the `admin` role and administrative permission rows. Therefore the three unapplied local migrations no longer need to assign those privileges to a fixed UUID.

Removed account-specific grants from `20251229091713` and `20251229092141`; retained only the `is_super_root` schema/function definition in `20251229092945`. The canonical migration chain no longer seeds a real root identity. The existing production account was not modified.

Added `supabase/scripts/bootstrap-root-admin.psql` and `docs/operations/ROOT_ADMIN_BOOTSTRAP.md`. This trusted-operator-only script accepts an explicit user ID and email, checks that the Auth email matches and is confirmed, requires the application profile, then grants role/permissions and writes an audit event in one transaction. It has not been executed.

Extended `scripts/audit-migrations.mjs` to detect fixed UUID seeds in privileged role/permission inserts and root-flag promotions. CI now runs the migration audit with `--check`, so these patterns fail the build instead of being merely informational.

The historical clones `agrilinksLast` and `agrilinks-e4e411ee` still contain their old root UUID seed statements; only the canonical validation branch was changed.


## 14. Critical tracked-secret incident

A source-only secret scan identified:
- Public repository `TheRuralTeam/agrilinksLast` has a tracked root `.env` containing a VAPID private key under a `VITE_` variable name.
- Private repository `TheRuralTeam/agrilinks-e4e411ee` contains the same VAPID pair in a tracked `.env`.
- Both repositories point to production Supabase project `oqcrfqtlfqwrxxmsjpaf` and the VAPID public/private values match exactly. The public repository's `.env` history includes a commit dated 2025-11-20.
- Private legacy archive `TheRuralTeam/AG_Global` contains a tracked backend `.env` with a JWT signing secret and a MongoDB connection endpoint. Its tree also contains tens of thousands of tracked dependency paths.

The public VAPID private key must be treated as compromised. Do not reproduce or reuse it. The `VITE_` prefix is never appropriate for a private VAPID key; only the public VAPID key belongs in the browser bundle.

Created cleanup PRs (all draft; not merged):
- `agrilinksLast` PR #3: https://github.com/TheRuralTeam/agrilinksLast/pull/3 — removes tracked `.env`, adds a client-safe `.env.example`.
- `agrilinks-e4e411ee` PR #1: https://github.com/TheRuralTeam/agrilinks-e4e411ee/pull/1 — removes tracked `.env`, adds ignore rules and a client-safe `.env.example`.
- `AG_Global` PR #2: https://github.com/TheRuralTeam/AG_Global/pull/2 — removes legacy backend `.env`, adds placeholders and a local ignore file.

These PRs only remove current-tree files; Git history still contains the old values. Required out-of-band actions:
1. Generate a fresh VAPID key pair in a trusted environment.
2. Update Supabase Edge Function secrets `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`.
3. Update Vercel `VITE_VAPID_PUBLIC_KEY` for the production web app and redeploy both web and Edge Functions.
4. Have users re-subscribe to push notifications after the public key changes.
5. After rotation, purge the compromised key from Git history in both clones and coordinate collaborator re-clones.
6. If the legacy `AG_Global` backend is still active, rotate its JWT signing secret and verify/rotate the database credential; if inactive, formally archive it.

No production secrets were read or changed, no VAPID key was generated, and no PR was merged. The Vercel project is not accessible through the current connected account; Supabase secret-management actions are not available through the current connector.


### Support-account seed removed

A further read-only production check confirmed the designated support account already exists, is an admin and has `is_root_admin=true`. Migration version `20260105163207` is not registered in production. Its email-specific root/admin promotion was removed from the canonical branch and from both historical clone PR branches. The earlier `20251210131755` UUID-based support role seed was also removed. Privileged account data is now provisioned only through the separate trusted-operator procedure.

The migration audit now detects both fixed-UUID and email-specific privileged seeds. CI enforces the scan with `--check`.


## 15. Migration ledger reconciliation — preliminary raw-content pass

A full inventory compared the production ledger with the canonical validation branch at commit `38ef654c4ce24b9a61e07008bddcdd37cf67de22`:
- 242 production ledger rows;
- 250 local migration files at that commit;
- 84 versions with the same timestamp;
- 40 exact same-version SQL text matches;
- 44 same-version content divergences;
- 60 additional local/remote pairs with exact SQL text but different timestamps;
- 98 remote rows with no raw-text match in the local migration directory;
- 106 local files with no raw-text match in the remote ledger.

This is a **raw text comparison**, not a semantic SQL equivalence proof. Supabase stores parsed statement arrays, so comments, statement splitting and formatting may produce false divergence/missing-source classifications. The result is a reconciliation backlog, not permission to repair the ledger.

Five confirmed same-version divergences were restored byte-for-byte from the production ledger: `20260917170000`, `20260917173000`, `20260927090000`, `20260928100000` and `20260928130000`. This preserves the applied production versions; local forward improvements must be expressed as new migrations.

Three missing applied migrations were recovered byte-for-byte from the production ledger: `20251107143143`, `20251107143222` and `20251114120903`. This restored the missing `request_email_confirmation(text)` definition required by the later auth hardening migration.

Several timestamp aliases were found around the November/December 2025 baseline. Account-specific seed migrations whose production SQL only assigns privileges to known identities are intentionally excluded from clean replay; their operational state is already present in production. The `is_super_root` schema/function was split into safe schema-only migration `20251229092946_super_root_schema_only.sql`. No production ledger entry was changed.

A semantic content-normalization pass and a complete classification of the remaining 39 same-version divergences / 98 raw unmatched remote entries are still required. Do not merge or push until that work and the current-head clean replay are complete.
