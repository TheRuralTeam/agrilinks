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
  - `20261130100000` — financial P0 reconciliation and immutable snapshot (repository filename/version candidate; remote ledger has a different applied sequence of financial migrations, so content equivalence remains unproven);
  - `20261202223852` — Agrilink ads schema baseline.

Apesar da ausência destas versões, as respectivas relações/estruturas estão presentes no catálogo de produção. Isto demonstra divergência entre o estado físico do schema e o histórico registado; não se deve inferir que uma migration está por aplicar apenas porque a sua versão não aparece no ledger.

## 3. Objectos confirmados no catálogo

Foram confirmadas as relações:

- `public.notifications` — RLS activo; aproximadamente **121 MB**; os cinco índices definidos no baseline de replay já existem com os mesmos nomes.
- `public.payment_allocations` — RLS activo; constraints, FKs e índices presentes.
- `public.marketplace_payouts`, `public.marketplace_payout_beneficiaries` e `public.marketplace_payout_audit` — presentes, com RLS activo.
- `public.agrilink_ads` e `public.agrilink_ad_ratings` — RLS activo.
- `public.pre_orders`, `public.freight_loads`, `public.driver_vehicles` e `public.driver_licenses`.
- `private.marketplace_payout_beneficiary_details` — presente e com RLS activo.
- Bucket `marketplace-payout-proofs` — presente e privado, limite de 8 MiB, com MIME types PDF/JPEG/PNG/WebP.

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

## 5. Reconciliação aprofundada — migration `20261123160000`

### 5.1 Prova de divergência entre o ficheiro histórico e produção

A versão `20261123160000` não consta do ledger remoto. O ficheiro histórico, porém, não é equivalente ao estado actual: contém uma função e trigger de libertação automática por confirmação de recepção do comprador. A migration `20261130100000_financial_p0_reconciliation_and_snapshot.sql` também não aparece como versão no ledger remoto. O ledger contém migrations posteriores com nomes/versões diferentes — incluindo `20261202123954`, `20261203195752` e `20261205230617` — e produção contém as tabelas e RPCs financeiras correspondentes. Isto é evidência de uma cadeia de implementação/reparação com versões divergentes, mas não prova que todos os statements de `20261130100000` tenham sido aplicados. Essa migration exige comparação integral de efeitos antes de qualquer decisão de repair. Inventário read-only dos objectos declarados no ficheiro confirmou que as duas tabelas (`marketplace_payment_terms`, `authorized_payment_reconciliations`), as 15 funções públicas e os dois triggers (`trg_prevent_payment_snapshot_mutation`, `trg_prevent_payment_reconciliation_mutation`) existem em produção. Esta é uma confirmação de presença, não de equivalência de corpos/ACLs: pelo menos `create_marketplace_payment_allocations()` e `create_freight_settlement_if_ready(uuid)` têm implementações actuais diferentes das definições desta migration. As versões e efeitos de cada RPC ainda precisam de diff integral.

| Objecto | Ficheiro histórico `20261123160000` | Produção observada |
|---|---|---|
| `create_marketplace_payment_allocations()` | Calcula alocações a partir de dados de encomenda/frete e regra histórica de 8% | Existe versão posterior baseada em `financial_snapshot` imutável, com comissão do fornecedor e do frete, reconciliação aritmética e três alocações bloqueadas |
| `trg_create_marketplace_payment_allocations` | Cria trigger em `payment_intents` | Existe |
| `marketplace_payouts` e `create_marketplace_payout_intent()` | Cria fila manual ao tornar alocação disponível | Tabela, função e trigger existem |
| `create_freight_settlement_if_ready(uuid)` | Usa fallback de preço e taxa fixa histórica de 8% | Existe versão posterior que valida snapshot financeiro, driver, moeda e taxa acordada |
| `release_marketplace_allocations_after_buyer_receipt()` | Liberta alocações no evento de confirmação de recepção, após verificações logísticas e pagamento da encomenda | Função ausente |
| `trg_release_marketplace_allocations_after_buyer_receipt` | Cria trigger em `freight_loads` | Trigger ausente |
| `admin_release_marketplace_allocations_after_delivery(uuid)` | Não é definida por esta migration | Existe, `SECURITY DEFINER`, `search_path='' `, ACL limitada e execução autorizada a utilizadores autenticados sujeitos a `assert_payment_admin()` |
| Beneficiários bancários | Modelo histórico público com referência de provider e dados mascarados | Além do modelo público, existe tabela privada com dados bancários e RPCs de submissão/revisão administrativa |

### 5.2 Controlo de libertação actualmente instalado

O corpo observado de `admin_release_marketplace_allocations_after_delivery(uuid)` exige, entre outras verificações:

1. autorização administrativa através de `assert_payment_admin()`;
2. carga em estado `delivered`, com fornecedor, motorista, comprador, pré-encomenda e os quatro timestamps de handover/pickup/delivery/receipt;
3. evidência associada à carga e ao motorista;
4. pré-encomenda ligada ao comprador, paga e aceite/concluída;
5. intenção de pagamento bem-sucedida, com snapshot financeiro e referência de provider;
6. registo em `authorized_payment_reconciliations` que corresponda a comprador, montante, moeda, beneficiário, referência de transferência e referência de crédito bancário;
7. separação de funções: o revisor da reconciliação não pode ser o administrador que liberta;
8. exactamente três alocações coerentes (seller, driver e platform_fee), com montantes reconciliados com o snapshot;
9. estado integralmente bloqueado ou integralmente libertado — estados parciais são recusados;
10. auditoria da libertação e criação/actualização da fila de payout manual.

A função é idempotente após libertação integral. As ACLs observadas concedem execução a `authenticated` e `service_role`, sem concessão a `PUBLIC` ou `anon`; a autorização administrativa é verificada dentro da função.

### 5.3 Consequência para o replay e para produção

Executar agora a migration histórica `20261123160000` não é uma operação neutra de ledger. Ela:

- recriaria `trg_release_marketplace_allocations_after_buyer_receipt` e a função automática que estão ausentes em produção;
- substituiria `create_marketplace_payment_allocations()` pela implementação histórica, removendo a dependência do snapshot financeiro imutável;
- substituiria `create_freight_settlement_if_ready(uuid)` pela versão histórica com regra fixa de 8%;
- reescreveria funções de beneficiário/payout para versões anteriores às validações adicionais presentes na produção.

A migration posterior `20261205230617_secure_marketplace_release_and_payout_bank_details.sql` contém explicitamente a remoção dos três triggers de cruzamento entre logística e finanças, incluindo `trg_release_marketplace_allocations_after_buyer_receipt`. Essa remoção posterior explica por que o objecto legado está ausente na produção actual, apesar da migration histórica ausente do ledger.

**Conclusão:** não executar a migration `20261123160000` isoladamente nem reparar a sua versão no ledger sem um plano de reconciliação que prove todos os efeitos posteriores. A ausência do trigger legado é intencional e deve ser preservada.

## 6. Divergência adicional de RLS

A auditoria encontrou duas policies SELECT activas em `public.payment_allocations`:

- `Payment participants can read allocations` — permite destinatário, comprador da intenção e administradores;
- `payment_allocations_select_own` — permite apenas o destinatário.

No PostgreSQL, policies permissivas da mesma operação são combinadas por OR. A segunda policy é redundante, não restringe a primeira. Deve ser removida numa migration de limpeza futura, depois de confirmar a origem e testar os perfis comprador, fornecedor, motorista e administrador. Não é necessário alterar produção para resolver o replay.

## 7. Decisão e plano para o ledger

**Não executar** `supabase db push`, `migration repair` ou aplicação selectiva da cadeia em produção neste estado.

Plano seguro:

1. Tratar `20261123160000` como migration histórica cujo efeito foi posteriormente substituído/retirado, e não como migration pendente para aplicação directa.
2. Fazer inventário objecto-a-objecto das migrations ausentes — incluindo `20261130100000` — e das migrations posteriores já registadas, incluindo tabelas, constraints, índices, funções, triggers, policies, grants e storage.
3. Determinar para cada versão ausente se todos os efeitos pretendidos já existem, se foram substituídos por versões posteriores, ou se falta algum efeito não destrutivo.
4. Só depois propor reconciliação de ledger. Não marcar versões como aplicadas sem prova objecto-a-objecto e sem confirmar que o replay limpo continua a construir o estado final esperado.
5. Manter a produção sem alterações enquanto não existir backup recuperável ou plano de reversão testado. O projecto está no plano Free e não foi identificado PITR disponível.

## 8. Limites da auditoria

Esta análise confirma objectos seleccionados e compara os baselines correspondentes; não constitui ainda um schema diff integral. Permanecem por validar:

- todas as tabelas, views, materialized views, enums e sequências;
- todas as constraints, índices, policies, grants e triggers;
- equivalência integral dos corpos/ACLs de todas as RPCs críticas;
- equivalência integral entre o estado reconstruído e produção;
- plano de reconciliação para as outras versões ausentes do ledger.

O replay limpo da PR #107 é uma prova de reconstrução numa base vazia, não uma autorização de upgrade incremental em produção.

## 9. Estado operacional

- Nenhuma escrita foi executada em produção.
- Nenhum pagamento, allocation, payout, beneficiário ou saldo foi alterado.
- Nenhuma migration foi aplicada nem reparada no ledger remoto.
- Os baselines de `payment_allocations` e `agrilink_ads` foram corrigidos na branch para maior fidelidade.
- A PR #107 passou clean replay, CI e CodeQL no head documentado; continua draft até a reconciliação de schema/ledger estar concluída.
- A PR #108 continua dependente da integração dos baselines de replay da PR #107.
