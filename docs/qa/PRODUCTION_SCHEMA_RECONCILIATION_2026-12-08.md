# AgriLink — reconciliação read-only do schema e migration ledger de produção

**Data:** 2026-12-08  
**Project ref:** `oqcrfqtlfqwrxxmsjpaf`  
**PR de reconstrução:** [#107](https://github.com/TheRuralTeam/agrilinks/pull/107)  
**Branch:** `audit/clean-replay-main-20261206`

## 1. Âmbito e método

Foi executada uma auditoria exclusivamente de leitura ao catálogo PostgreSQL, ao schema `public`, ao schema `private`, às constraints, índices, RLS/policies, triggers e ao `supabase_migrations.schema_migrations`.

Todas as consultas foram encapsuladas em transacções `READ ONLY`. Não foram executados `CREATE`, `ALTER`, `DROP`, `INSERT`, `UPDATE`, `DELETE`, `db push` ou `migration repair`. Não foram lidos registos de compradores, pagamentos, contas bancárias ou beneficiários.

## 2. Estado observado do ledger

- Entradas no ledger: **243**.
- Última versão registada: **`20261205230617`**.
- As seguintes versões não constam do ledger remoto:
  - `20251203044747` — notifications baseline;
  - `20261123150000` — payment allocations legacy baseline;
  - `20261123160000` — marketplace payment allocations and release;
  - `20261202223852` — Agrilink ads schema baseline.

Apesar da ausência destas versões, as respectivas relações/estruturas estão presentes no catálogo de produção. Isto demonstra divergência entre o estado físico do schema e o histórico registado; não se deve inferir que uma migration está por aplicar apenas porque a sua versão não aparece no ledger.

## 3. Objectos confirmados no catálogo

Foram confirmadas as relações:

- `public.notifications` — RLS activo; aproximadamente **121 MB**; os cinco índices definidos no baseline de replay já existem com os mesmos nomes.
- `public.payment_allocations` — RLS activo; constraints, FKs e índices presentes.
- `public.agrilink_ads` e `public.agrilink_ad_ratings` — RLS activo.
- `public.pre_orders`, `public.freight_loads`, `public.driver_vehicles` e `public.driver_licenses`.
- `private.marketplace_payout_beneficiary_details`.

As colunas relevantes de veículos e licenças existem em produção, incluindo estado de verificação, capacidade, condições de segurança, manutenção, inspecção e seguro. O catálogo confirma os estados `pending_review`, `approved` e `rejected`.

## 4. Correcções de fidelidade aplicadas aos baselines de replay

### 4.1 `payment_allocations`

A comparação do catálogo revelou diferenças no baseline inicial: tipo de `amount`, acção de eliminação das FKs, nomes de índices e nome da constraint UNIQUE.

O ficheiro `20261123150000_payment_allocations_legacy_baseline.sql` foi alinhado com a estrutura observada:

- `amount numeric` (sem precisão/escala artificial);
- `ON DELETE RESTRICT` nas FKs de payment intent, order e recipient;
- `currency char(3)` com validação de maiúsculas;
- nome explícito da constraint UNIQUE igual ao catálogo;
- índices `idx_payment_allocations_payment` e `idx_payment_allocations_recipient`, evitando duplicar os índices já existentes em produção.

A constraint de beneficiário para `platform_fee` é acrescentada pela migration posterior `20261123160000`.

### 4.2 `agrilink_ads`

O ficheiro `20261202223852_restore_agrilink_ads_schema_baseline.sql` foi alinhado com o catálogo observado:

- `rating_average numeric(3,2)`;
- FK de `created_by` com `ON DELETE CASCADE`;
- índice parcial `agrilink_ads_active_created_idx` sobre anúncios activos.

### 4.3 `notifications`

Os nomes e definições dos cinco índices observados coincidem com o baseline `20251203044747_notifications_baseline.sql`. A tabela contém as duas FKs observadas, para `auth.users` e `public.users`, e RLS está activo.

## 5. Bloqueio crítico: migration histórica ausente do ledger

A migration `20261123160000_marketplace_payment_allocations_and_release.sql` não consta do ledger remoto. Contudo, a migration contém lógica histórica que cria o trigger `trg_release_marketplace_allocations_after_buyer_receipt` e a função `release_marketplace_allocations_after_buyer_receipt()`.

Na consulta aos triggers actuais de `public.freight_loads`, esse trigger legado não está presente. O desenho financeiro mais recente exige reconciliação independente e controlo de libertação por RPC administrativa.

Se a migration histórica ausente for executada agora, depois de migrations posteriores já registadas, pode recriar o trigger legado e substituir funções que entretanto foram endurecidas. Isso constitui risco de regressão financeira.

**Decisão:** não executar `supabase db push`, `migration repair` ou aplicação selectiva desta cadeia em produção até concluir uma reconciliação explícita do ledger e dos corpos actuais das funções/triggers. Não marcar a versão como aplicada sem prova objecto a objecto.

## 6. Limites da auditoria

Esta análise confirma objectos seleccionados e compara os baselines correspondentes; não constitui ainda um schema diff integral. Permanecem por validar:

- todas as tabelas, views, materialized views, enums e sequências;
- todas as constraints, índices, policies, grants e triggers;
- corpos e ACLs das funções/RPCs críticas, sobretudo pagamentos e entregas;
- equivalência integral entre o estado reconstruído e produção;
- plano seguro para reconciliar versões ausentes sem executar migrations históricas obsoletas.

O replay limpo da PR #107 continua a ser uma prova de reconstrução numa base vazia, não uma autorização de upgrade incremental em produção.

## 7. Estado operacional

- Nenhuma escrita foi executada em produção.
- Nenhum pagamento, allocation, payout, beneficiário ou saldo foi alterado.
- Nenhuma migration foi aplicada nem reparada no ledger remoto.
- Os baselines de `payment_allocations` e `agrilink_ads` foram corrigidos na branch para maior fidelidade.
- A PR #107 permanece draft até passar novamente o replay e concluir a reconciliação do schema/ledger.
