# Production migration-ledger reconciliation inventory

Date: 2026-12-05
Repository: `TheRuralTeam/agrilinks`
Branch: `refactor/database-state-isolation-20261204`
Production Supabase project: `oqcrfqtlfqwrxxmsjpaf`

## Current inventory

Read-only comparison of the production `supabase_migrations.schema_migrations` versions against the migration filenames in the branch:

- Production ledger rows: **242**
- Local migration files in the branch: **279**
- Same-version overlap: **138**
- Production versions without a same-version file in this branch: **104**
- Local versions not recorded in production: **141**
- Latest production ledger version: **20261203195752**

These are exact version-set counts. I also compared the SQL for all 138 same-version overlaps against the production `statements` arrays using lexical token normalization (comments and formatting whitespace ignored; string literals and function bodies retained): **121 exact SQL matches and 17 content divergences**. A missing same-version file is not proof that the SQL is missing from the branch: it may be represented by a timestamp alias, consolidated baseline, or a later migration. **Do not use these lists for `migration repair` or blind `db push`.**

## Same-version content divergences

The following 17 versions exist in both the production ledger and the branch, but their SQL is not identical after lexical normalization. Each must be restored byte-for-byte from the production `statements` array or its intended change must be moved into a new forward migration:

```text
20260917170000
20260917173000
20260927090000
20260928100000
20260928130000
20261003000000
20261004120000
20261005100000
20261006222118
20261007075439
20261009120808
20261014090931
20261101010028
20261125082808
20261125085228
20261202161442
20261202223938
```

Do not overwrite any of these applied versions until each diff has been classified and the correct forward-only repair path is documented.

## Production versions without a same-version branch file

```text
20251022110852
20251022113559
20251024093516
20251024101313
20251102025755
20251102030039
20251104003627
20251105095441
20251105095532
20251105095637
20251105095750
20251106114353
20251106114439
20251106120618
20251106120745
20251107143259
20251107143417
20251107152454
20251108042130
20251108042733
20251108183144
20251112093255
20251112093333
20251112124923
20251113233038
20251113233739
20251114115939
20251114120307
20251201133832
20251203044744
20251203044839
20251203050453
20251204113035
20251210131753
20251215032034
20251215033158
20251215113859
20251217002631
20251219153920
20251227193538
20251228232816
20251228234250
20251229073857
20251229090627
20251229091710
20251229092139
20251229092943
20260105145932
20260105150028
20260105163205
20260105163448
20260120143707
20260207115918
20260207230004
20260410010425
20260410010504
20260412235841
20260503055602
20260504005144
20260506022840
20260806004552
20260806004640
20260919000000
20261003010000
20261003020000
20261003130000
20261003140000
20261004130000
20261006100000
20261006221756
20261006222808
20261006230818
20261007080314
20261007110108
20261007110149
20261007195919
20261007195932
20261007200042
20261007200933
20261007200939
20261007220252
20261007220347
20261008101546
20261008102346
20261008102520
20261008102609
20261008125355
20261008183535
20261008183545
20261008183558
20261008183644
20261008183932
20261008183946
20261008184325
20261008184409
20261008185236
20261008185942
20261008190006
20261008203450
20261019214825
20261121051455
20261121051847
20261126160209
20261130141204
```

## Branch versions not recorded in production

```text
20250922091452
20250922091531
20250924052136
20251009112207
20251020095818
20251024101318
20251102025757
20251102030041
20251104003630
20251105095443
20251105095534
20251105095639
20251105095640
20251105095752
20251106114356
20251106114441
20251106120620
20251106120746
20251106120747
20251201133833
20251201133834
20251203044747
20251203044748
20251203044841
20251203050455
20251204113037
20251215032036
20251215032037
20251215033201
20251215113901
20251217002633
20251219150000
20251219153922
20251227193540
20251228232819
20251228234252
20251229073900
20251229090629
20251229092946
20260105145934
20260105150030
20260105163450
20260120143710
20260207115921
20260207230007
20260503055605
20260504005147
20260506022844
20260904000000
20260904010000
20260917200000
20260917210000
20260918000000
20260918010000
20260918015000
20260918020000
20261005090000
20261006180000
20261006190000
20261007000000
20261007003000
20261007010000
20261007023000
20261007030000
20261007074000
20261007075043
20261007075044
20261007075450
20261007080000
20261007091000
20261007100000
20261007103000
20261007105000
20261007110000
20261007113000
20261007210000
20261008073000
20261008110000
20261008124444
20261008130000
20261008131000
20261008140000
20261008143000
20261008144000
20261008145000
20261008150000
20261008173000
20261008182000
20261008203000
20261008204500
20261008211000
20261008213000
20261008215000
20261009200000
20261009203000
20261010100000
20261010120000
20261012130000
20261012134000
20261012142800
20261012143600
20261012145000
20261012150000
20261012173000
20261012174000
20261015211500
20261119120000
20261122190000
20261122215100
20261123000000
20261123093000
20261123120000
20261123160000
20261124090000
20261124120000
20261124170000
20261124180000
20261124190000
20261124200000
20261124210000
20261129231651
20261130010000
20261130100000
20261130110000
20261201120000
20261201221800
20261201224000
20261201230500
20261202140600
20261202141800
20261202143100
20261202210000
20261204100000
20261204110000
20261204120000
20261204130000
20261204150000
20261204170000
20261204170100
20261205100000
20261205100100
```

## Reconciliation status

The clean replay on an earlier branch head `442d219548f8856df10d98885757e5abefe8d9af` passed in GitHub Actions run `47503110968`, including full empty-database migration replay, ledger verification, user-connection privacy, P2P beneficiary archive controls, and messaging RPC authorization. On the latest reviewed code head `3d64f5755f976bcc3150416c2139c8edfe6ce23e`, the marketplace SQL regression job and build job passed in rerun attempt of workflow `47505409976`; the clean replay passed on branch checkout `3d91134b517c079ce479b0868414cb29e8d96cb4` in rerun of GitHub Actions run `47503110968` (job `145630085039`), including empty-database migration replay, ledger verification, user-connection privacy, P2P beneficiary archive controls, and messaging RPC authorization. The full production-to-branch content classification is **still not complete**; the 17 divergences and timestamp-alias candidates remain to be individually reconciled. The next required pass must compare the exact statement arrays stored in the production ledger with branch SQL, and classify every version as:

1. Exact same-version SQL match.
2. Exact SQL match under a different timestamp/name (alias).
3. Production-applied SQL whose original source is missing from the branch.
4. Local-only/unapplied migration.
5. Same-version SQL divergence (must be fixed with a new forward migration, never by rewriting an applied version).
6. Consolidated/reconstructed baseline whose dependency coverage has been proved.

For every production row, the `statements` array in the production migration ledger is the historical source of truth. Recover original SQL from that array; do not synthesize historical migrations.

## Financial release correction identified

Read-only production catalog checks confirm:

- `public.admin_release_marketplace_allocations_after_delivery(uuid)` is absent.
- Three unsafe legacy triggers remain on `public.freight_loads`: `trg_release_marketplace_allocations_after_buyer_receipt`, `trg_complete_pre_order_after_buyer_receipt`, and `sync_pre_order_after_freight_load_status`.
- The required production dependencies already exist: `assert_payment_admin()`, `create_freight_settlement_if_ready(uuid)`, `marketplace_payout_beneficiaries`, and `marketplace_payout_audit`.
- The source migration versions `20261130100000` and `20261204150000` are not recorded in the production ledger. The new forward-only correction is therefore kept in a new version rather than attempting to replay either historical file.
- No production migration, trigger, payment, payout, or beneficiary record was changed during this inventory.

## New forward-only correction on the branch

`supabase/migrations/20261205100100_secure_marketplace_release_and_payout_bank_details.sql`

It installs the explicit four-eyes release RPC, removes the three legacy triggers, validates bank-credit reconciliation and allocation splits against the immutable payment snapshot, and adds private storage plus owner submission/admin review RPCs for supplier/driver payout bank details. The admin UI supports pending/verified filtering and reasoned deactivation, while preventing deactivation during an in-progress payout. It does not alter the production ledger until separately applied.

## Safety gate

- Do not run `migration repair`, `db push`, or production DDL while the content reconciliation is incomplete.
- Keep marketplace payment initiation and allocation-producing traffic blocked while the unsafe production trigger remains installed.
- Clean replay and the current CI SQL regression gates passed on this branch (run `47503110968`); this does not replace a production-schema upgrade rehearsal.
- Prepare a reviewed, ordered production upgrade plan only after every migration version is content-classified and a production-upgrade rehearsal is complete.
- Production application requires a separate explicit approval.


## Reconciliação detalhada — 2026-12-05

A comparação completa entre a árvore local e os 242 registos do ledger confirmou **121 conteúdos equivalentes na mesma versão, 17 divergências, 37 aliases exactos por conteúdo, 67 versões remotas sem fonte SQL local exacta e 104 ficheiros locais sem correspondência remota exacta**. A listagem completa, os mapas de alias, os detalhes das divergências e o estado do esquema de produção estão em [PRODUCTION_MIGRATION_LEDGER_DEEP_RECONCILIATION_2026-12-05.md](PRODUCTION_MIGRATION_LEDGER_DEEP_RECONCILIATION_2026-12-05.md). O ensaio de upgrade sobre snapshot de produção continua bloqueado; o replay limpo não o substitui.
