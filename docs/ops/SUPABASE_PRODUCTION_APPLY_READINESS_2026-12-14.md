# Preparação de aplicação controlada ao Supabase — 2026-12-14

**Estado: PREPARADO PARA REVISÃO; NÃO AUTORIZADO E NÃO APLICADO.**

Projecto: `oqcrfqtlfqwrxxmsjpaf` (AgriLink, região `sa-east-1`, PostgreSQL 17.6.1, estado `ACTIVE_HEALTHY`).
Repositório: `TheRuralTeam/agrilinks`.
Branch: `audit/marketplace-lifecycle-20261213`.
PR: #130 — aberto, Draft, não merged.

Este documento é um plano de execução e reconciliação. Não constitui autorização para executar DDL/DML, aplicar migrations, fazer merge ou publicar.

## 1. Estado Git e validação

- HEAD auditado antes desta adenda: `c76d96dc78fdb054d030e1f6f1730b16c9a597ad`.
- O PR permanece Draft e não merged.
- No HEAD acima, o workflow Driver freight notification SQL terminou com sucesso (run `49298015013`).
- O job Marketplace SQL integration terminou com sucesso no run `49298015047`.
- O job build desse run ainda estava em execução na última consulta; o clean replay pull_request `49298015042` estava pendente. Não declarar todos os gates verdes até terminar a validação do SHA final.
- Os três workflows anteriores no commit `1b8e89715ba64b5abc67c64f8ff8e1e549b22401` terminaram com sucesso, incluindo CI, integração SQL e clean replay. Isso é evidência do commit anterior, não substitui os gates do HEAD actual.

### Correção de sequência preparada no Git

A migration `20261213210000_competing_freight_proposals.sql` era anterior, por timestamp, às migrations de guard de despacho já aplicadas na produção (`20261214010617` e `20261214012419`). Aplicá-la fora da ordem histórica, como é necessário neste projecto com drift, redefiniria a função de guard para uma versão anterior e substituiria parte dos triggers actuais.

No commit `daefd12a858abbc8e4a1b13c2b6a966df6619c00`, a migration de propostas deixou de recriar a função e os triggers de atribuição. O guard mais recente fica sob responsabilidade das migrations forward-only já instaladas. No commit `c76d96dc78fdb054d030e1f6f1730b16c9a597ad`, o contrato SQL passou a exigir o guard fail-closed, a protecção contra autoatribuição e os dois triggers de INSERT/UPDATE.

Esta correção ainda precisa de clean replay e CI verdes no SHA final antes de qualquer aplicação.

## 2. Reconciliação do ledger

Snapshot consultado directamente:

| Inventário | Quantidade |
|---|---:|
| Ficheiros locais de migration na branch | 289 |
| Versões no ledger remoto | 256 |
| Correspondências por timestamp exacto | 93 |
| Ficheiros locais sem timestamp exacto no ledger | 196 |
| Versões remotas sem timestamp exacto local | 163 |

Estas diferenças **não são uma lista de migrations pendentes**. Existem migrations antigas com nomes/timestamps diferentes, migrations substituídas por versões forward-only e objectos remotos já existentes. Não executar `supabase db push` nem `migration repair` para tentar alinhar estes números.

Entre os 20 ficheiros de migration alterados pelo PR, 2 timestamps já estão no ledger remoto e 18 não estão. Dos 18 ausentes:
- `20261206120000_notify_drivers_using_registered_vehicle_capacity.sql` é uma versão histórica substituída pela migration forward-only `20261214010617_enforce_approved_driver_dispatch_forward.sql`, que já consta no ledger. **Não aplicar a versão antiga.**
- Os outros 17 timestamps são candidatos a reconciliação, não autorizações automáticas de aplicação:
  - `20261213100000_enforce_latest_kyc_status_for_beneficiary_activation.sql`
  - `20261213120000_revoke_beneficiary_access_on_kyc_regression.sql`
  - `20261213130000_enforce_custody_review_actor_separation.sql`
  - `20261213150000_restore_p2p_beneficiary_controls_forward.sql`
  - `20261213160000_preserve_marketplace_history_on_delete.sql`
  - `20261213165000_restore_payment_refunds_contract_forward.sql`
  - `20261213167500_restore_legacy_freight_tracking_locations_forward.sql`
  - `20261213168000_restore_freight_settlements_contract_forward.sql`
  - `20261213170000_preserve_user_financial_history_on_delete.sql`
  - `20261213180000_restore_idempotent_freight_location_history.sql`
  - `20261213193000_snapshot_marketplace_pre_order_unit.sql`
  - `20261213200000_harden_marketplace_event_ledger_retention.sql`
  - `20261213200500_restore_admin_notification_fanout.sql`
  - `20261213210000_competing_freight_proposals.sql`
  - `20261213220000_reconcile_user_type_constraint.sql`
  - `20261213223000_restore_user_notification_rpc.sql`
  - `20261214150000_expand_admin_custody_review_workflow.sql`

Já constam no ledger:
- `20261214010617_enforce_approved_driver_dispatch_forward.sql`
- `20261214012419_restore_marketplace_commercial_assignment_guard.sql`

Não reaplicar estes dois ficheiros. O catálogo remoto confirmou os triggers `trg_enforce_approved_driver_freight_assignment` e `trg_enforce_approved_driver_freight_assignment_update`.

## 3. Pré-condições e efeitos de dados identificados

As consultas abaixo foram read-only.

### 3.1 Propostas concorrentes e cargas existentes

O catálogo remoto ainda não tem `public.freight_load_proposals` nem `public.freight_load_proposal_events`.

Snapshot de `freight_loads`:
- 24 cargas no total;
- 16 sem motorista; a migration de propostas altera o default de aprovação do fornecedor para `false` e repõe esse valor nas cargas sem motorista;
- 8 atribuições marketplace cumprem os filtros de importação da migration;
- 1 dessas 8 satisfaz todos os critérios históricos para ser importada como `approved`;
- 7 serão preservadas como `legacy_assigned`, não como aprovações comerciais novas.

Antes de executar esta migration, guardar contagens e snapshot dos campos de atribuição, aprovações, preço, veículo e rota. Depois, confirmar que as 8 propostas e os respectivos eventos foram criados, que 7 mantêm explicitamente o estado legado e que nenhuma carga foi atribuída ou desatribuída por efeito lateral. O clean replay não substitui esta reconciliação de produção.

### 3.2 KYC e beneficiários

Snapshot:
- `private.identity_verification_cases`: 0 casos;
- beneficiários de payout: 3, todos fora do estado verificado;
- beneficiários P2P: 0;
- payouts em `awaiting_manual_payout` ou `failed`: 0.

As migrations KYC não devem inventar verificações nem aprovar beneficiários. Com zero casos KYC, nenhum utilizador tem actualmente um caso `verified` mais recente. A elegibilidade deve permanecer bloqueada até existir verificação legítima e revisão autorizada.

### 3.3 Custódia dos destinatários de pagamento

A migration `20261214150000` ainda não está no ledger. A tabela de eventos `private.payment_recipient_custody_events` e o bucket `payment-custody-evidence` ainda não existem.

Backfill previsto, calculado a partir dos quatro destinatários actuais:
- 2 registos passam para `approved` por já terem verificação de custódia, criador e verificador distintos;
- 2 passam para `pending_review`;
- 0 ficam `not_configured`.

O estado `approved` do histórico de custódia não activa automaticamente o destinatário nem substitui a verificação bancária, a autorização institucional ou a reconciliação. As decisões novas exigem referência, fundamentação, revisor diferente do configurador e evidência privada. Confirmar os quatro registos antes/depois sem expor dados bancários em logs.

### 3.4 Tabelas já existentes que exigem comparação semântica

As tabelas `payment_refunds`, `freight_tracking_locations` e `freight_settlements` já existem no remoto e estavam vazias no snapshot de contagem. Como algumas migrations candidatas usam `CREATE TABLE IF NOT EXISTS`, isso não garante que as colunas, constraints, índices, RLS, policies e grants sejam equivalentes. Comparar cada definição completa antes de executar qualquer migration de restauração.

A tabela `freight_load_locations` existe e tinha 7 colunas no snapshot. A migration GPS acrescenta o contrato de amostra idempotente; confirmar que a transformação e os defaults são compatíveis. O snapshot de contagem indicava zero linhas nessa tabela.

A tabela `pre_orders` tem 33 registos e ainda não tinha `product_unit_snapshot`. A migration de snapshot adiciona a coluna nullable e usa a unidade do produto para novas pré-compras; registos históricos sem prova segura ficam NULL, sem inventar a unidade original.

### 3.5 Storage e dados persistentes

- Foram encontrados 9 buckets e 540 objectos em `storage.objects`.
- O bucket `payment-custody-evidence` ainda não existe.
- Um dump SQL não contém os bytes dos objectos de Storage. Exportar e validar separadamente os ficheiros, metadados, políticas, buckets e configuração de acesso.
- Há dados operacionais relevantes, incluindo aproximadamente 148 mil notificações; não executar reset, truncate ou limpeza global.

### 3.6 Supabase Advisors

A consulta de issues com severidade `critical` devolveu zero findings; os checks de segurança, performance e health estavam completos. Existem warnings de baseline que devem ser comparados antes/depois, não corrigidos em lote durante esta aplicação.

## 4. Bloqueios de qualidade antes de produção

### P0 — backup e restore

O backup lógico anterior foi criado em 13-12-2026:
- `data.sql`: 50.186.985 bytes;
- `schema.sql`: 858.905 bytes;
- `roles.sql`: 716 bytes;
- os checksums dos três ficheiros passaram;
- o checksum do `MANIFEST.txt` não passou;
- cópia física separada e cópia no telefone foram confirmadas pelo utilizador;
- o restore ainda não foi ensaiado;
- Storage binário e configuração externa de Auth/providers não estão incluídos.

Antes de qualquer escrita:
1. Confirmar no painel Supabase Pro um backup gerido recente, com data/hora e estado.
2. Gerar novo backup lógico e manifest/checksums coerentes, mantendo a cópia anterior.
3. Exportar Storage e inventário de Edge Functions/configuração externa separadamente.
4. Restaurar o backup num PostgreSQL 17 isolado e validar schema, roles, dados, funções, triggers, policies, extensões e contagens.
5. Documentar o resultado do restore e a divergência esperada entre dados/Storage/serviços externos.
6. Se o restore falhar ou estiver incompleto, parar.

### P0 — testes runtime de retenção de histórico

As migrations `20261213160000` e `20261213170000` substituem funções administrativas que contêm operações DELETE para dados associados. Os testes actuais de retenção verificam principalmente estrutura, triggers, RLS e ACLs; não simulam ainda todas as tentativas de DELETE com dados sintéticos e invariância das linhas/contagens.

Antes da aplicação, criar testes runtime isolados que:
- tentem apagar produto com histórico comercial;
- tentem apagar pré-compra/encomenda/carga com eventos ou evidência;
- tentem apagar utilizador com histórico financeiro/logístico;
- confirmem erro esperado e que linhas, totais, alocações e eventos permanecem inalterados;
- testem também a eliminação permitida de registos sem histórico, se aplicável.

### P1 — reconciliação semântica e sequência

A sequência candidata deve respeitar as dependências e o estado já aplicado. Não executar os 17 ficheiros apenas porque faltam no ledger por timestamp.

1. Rever KYC: `13100000`, depois `13120000`.
2. Rever separação de atores de custódia: `13130000`.
3. Rever controlos P2P: `13150000`.
4. Completar testes runtime e só então considerar retenção marketplace: `13160000`.
5. Comparar contratos remotos antes das restaurações: `13165000`, `13167500`, `13168000`.
6. Completar testes runtime e só então considerar retenção financeira de utilizador: `13170000`.
7. Rever GPS idempotente: `13180000`.
8. Rever snapshot de unidade comercial: `13193000`.
9. Rever retenção do ledger de eventos: `13200000`.
10. Rever fanout de notificações: `13200500`.
11. Aplicar propostas concorrentes: `13210000`, depois de snapshot e reconciliação dos 8 registos existentes.
12. Rever constraint de tipo de utilizador: `13220000`.
13. Rever RPC de notificação: `13223000`.
14. Rever e aplicar o workflow de custódia: `14150000`.

Esta ordem é uma proposta para revisão, não uma sequência aprovada. Cada migration requer comparação dos objectos que altera, pré-condições verificadas, execução isolada e pós-verificação. Se uma migration já estiver semanticamente representada por outro timestamp, não a executar; documentar equivalência e só reconciliar o ledger com método aprovado.

## 5. Execução controlada — quando autorizada

- Não usar `supabase db push` global.
- Não usar `migration repair` para forçar correspondências.
- Não executar DDL/DML manual em paralelo com migrations.
- Aplicar uma migration de cada vez com o SQL exacto revisto, registando nome, hash, hora, resultado e verificação pós-aplicação.
- Parar imediatamente em erro, lock inesperado, contagem divergente ou definição remota diferente do pressuposto.
- Não avançar para a seguinte enquanto a anterior não tiver pós-verificações aprovadas.
- Não libertar pagamentos, activar destinatários, aprovar KYC ou alterar dados bancários como parte desta operação.

### Pós-verificações mínimas

- Ledger: versão e nome da migration registados exactamente uma vez.
- Catálogo: tabelas, colunas, constraints, índices, triggers, funções e overloads conforme esperado.
- Segurança: RLS activa, policies e grants restritos, sem execução anon indevida.
- Despacho: apenas os dois triggers previstos; função fail-closed, com teste de autoatribuição e aprovação bilateral.
- Propostas: 8 importações esperadas, 1 aprovada historicamente e 7 `legacy_assigned`; nenhum pagamento criado.
- KYC/custódia: nenhum estado verificado inventado; 2/2 backfills de custódia reconciliados com os registos de origem.
- Histórico: DELETE bloqueado nos cenários de teste e contagens invariantes.
- Financeiro: zero novas intenções, alocações, payouts ou liquidações criadas pelas migrations.
- Storage: bucket de evidência privado, limites MIME/tamanho e policies verificadas.
- Advisors: comparar com o baseline e justificar qualquer finding novo.

## 6. Critério de decisão

**Estado actual: NÃO APROVADO PARA APLICAÇÃO REMOTA.**

Faltam:
- CI e clean replay verdes no SHA final depois da correção de sequência;
- testes runtime de DELETE/retention;
- restore isolado aprovado;
- backup gerido recente confirmado;
- export/recuperação de Storage e configuração externa;
- comparação semântica das tabelas já existentes;
- aprovação explícita da sequência exacta.

O PR #130 permanece Draft. Não fazer merge, deploy, aplicação remota ou certificação E2E nesta fase. A autorização de aplicação deve ocorrer apenas depois de todos os gates acima estarem documentados e aprovados.


## 7. Actualização de auditoria — 2026-12-15 (PR #132)

**Estado: ainda NÃO aprovado para aplicação remota.** Esta secção substitui qualquer leitura desactualizada do estado anterior do PR; não altera os gates P0 acima.

### Git e testes

- PR #132: branch `fix/bank-confirmed-stock-reservation-20261214`, HEAD `4bad646dab4ce009af07e4cdbafd750b5649c45a`, aberto, Draft e não merged.
- No SHA anterior `04f798c1665ab658516755582adaedd72b09f84a`, CI, Supabase clean migration replay e Driver freight notification SQL passaram (runs `49423524078`, `49423524262` e `49423524126`).
- Depois desses resultados foi detectado e corrigido um risco de trigger duplicado: a produção já possui `require_pre_order_delivery_coordinates`, ligado a `validate_pre_order_delivery_coordinates()`. A migration agora remove esse nome legado antes de criar o trigger canónico `trg_validate_pre_order_delivery_coordinates`.
- O teste de contrato passou a exigir exactamente um trigger não interno ligado à função de validação e a verificar o trigger que cria as três allocations bloqueadas (`seller`, `driver`, `platform_fee`) após sucesso do pagamento.
- Os workflows ainda não foram observados no novo HEAD `4bad646...`; os resultados verdes do SHA anterior não certificam estas alterações adicionais. Manter Draft até nova execução verde.

### Estado remoto confirmado por consultas read-only

- Projecto `oqcrfqtlfqwrxxmsjpaf`: `ACTIVE_HEALTHY`, PostgreSQL 17.6.1.
- Última versão no ledger remoto: `20261214012419`. A migration `20261214190000_reserve_marketplace_stock_after_bank_credit.sql` não foi aplicada.
- O trigger de validação legado está presente em produção uma única vez; não existe ainda o trigger canónico novo.
- Existem 33 pré-compras e todas permanecem unpaid.
- Produto `5404da1c-b944-4aca-ba7f-3c606d65d08b`: `quantity=933`, `reserved_quantity=2032`, soma das pré-compras com `stock_reserved=true` = 2002; divergência +30. Duas pré-compras aceites e unpaid, quantidades 30 e 35, não têm reserva; duas pendentes com reservas de 1002 e 1000 explicam os 2002.
- Produto `79edbb8b-39c1-4d85-8f2e-fce191be2438`: produto `removed`, `quantity=0`, `reserved_quantity=200`, soma das reservas declaradas = 0. Há pré-compras históricas aceites/rejeitadas sem `stock_reserved=true`; não há base suficiente para atribuir os 200 ao pedido certo.
- **Não corrigir automaticamente** qualquer dos dois saldos nem reactivar o produto removido. A reconciliação exige evidência comercial/financeira por registo e plano de compensação aprovado.

### Advisors e segurança

- Consulta actual de severidade `critical`: zero findings; checks de security, performance e health completos.
- Permanecem warnings, incluindo funções `SECURITY DEFINER` executáveis por `authenticated` e políticas permissivas múltiplas. O aviso, isoladamente, não prova ausência de autorização no corpo da função. Rever cada RPC, grants e guardas; não revogar em lote nem quebrar operações administrativas.

### Recuperação

- O backup lógico e as cópias externas descritas nas secções anteriores continuam sem ensaio de restauro isolado demonstrado nesta execução.
- Para executar o ensaio, os ficheiros reais `roles.sql`, `schema.sql`, `data.sql`, `MANIFEST.txt` e `SHA256SUMS` têm de estar disponíveis no ambiente de recuperação. Registos de terminal ou caminhos locais do Windows não substituem os bytes do backup.
- Storage binário, Auth/provider settings, secrets e configuração externa continuam a exigir exportação/verificação separada.

**Decisão:** não fazer merge, não aplicar migrations em produção, não corrigir stock histórico e não publicar até: (1) workflows verdes no HEAD actual; (2) restauro isolado aprovado; (3) Storage/configuração externa recuperáveis; (4) reconciliação semântica e financeira dos saldos históricos; (5) plano de rollback e pós-verificação aprovado.
