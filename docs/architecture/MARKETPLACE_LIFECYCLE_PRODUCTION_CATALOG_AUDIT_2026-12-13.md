# Verificação read-only do catálogo Supabase — ciclo marketplace — 2026-12-13

## Limites e método

- Projeto consultado: AgriLink (`oqcrfqtlfqwrxxmsjpaf`), região `sa-east-1`, PostgreSQL 17.6.1, estado `ACTIVE_HEALTHY`.
- Consultas executadas: listagem de tabelas/migrations e SELECTs a `pg_indexes`, `pg_constraint`, `pg_trigger` e `pg_proc`.
- Todas as operações foram de leitura. Não houve DDL, DML, aplicação de migrations, criação de branch Supabase, deploy ou alteração de dados.
- As contagens de linhas são um snapshot do momento da consulta e podem mudar. Não constituem prova de execução funcional.

## Estado observado

- 96 tabelas no schema `public`.
- Última migration registada no ledger remoto: `20261212214852 chat_presence_and_attachment_limits`.
- Contagens comunicadas pelo catálogo no momento da consulta:
  - `pre_orders`: 32
  - `orders`: 0
  - `freight_loads`: 23
  - `freight_load_events`: 1
  - `freight_load_locations`: 0
  - `freight_load_location_history`: 0
  - `freight_delivery_evidence`: 0
  - `order_transaction_events`: 97
  - `payment_intents`: 0
  - `authorized_payment_reconciliations`: 0
  - `payment_allocations`: 0
  - `marketplace_payment_terms`: 3
  - `payment_authorized_recipients`: 4
  - `driver_vehicles`: 4
  - `driver_licenses`: 5

As contagens zero de evidências, intents, reconciliações e alocações significam apenas que não havia linhas nessas tabelas no snapshot consultado. Não demonstram que os fluxos estejam defeituosos, mas também não permitem afirmar que o percurso financeiro/logístico tenha sido comprovado com transações reais.

## Constraints e índices confirmados

### Transporte

- Índice único real: `freight_loads_pre_order_id_uidx` em `freight_loads(pre_order_id)`, filtrado para valores não nulos. Mantém o limite de uma carga por pré-compra.
- Índice único real: `freight_delivery_evidence_freight_load_id_key` em `freight_delivery_evidence(freight_load_id)`. Mantém o limite de uma evidência por carga.
- `freight_loads.pre_order_id` referencia `pre_orders(id)` com `ON DELETE CASCADE`.
- `freight_delivery_evidence.freight_load_id` referencia `freight_loads(id)` com `ON DELETE RESTRICT`.
- `freight_delivery_evidence.driver_id` referencia `users(id)` com `ON DELETE RESTRICT`.

### Ledger

- `order_transaction_events.pre_order_id` referencia `pre_orders(id)` com `ON DELETE CASCADE`.
- `order_transaction_events.order_id` referencia `orders(id)` com `ON DELETE CASCADE`.
- `order_transaction_events.freight_load_id` referencia `freight_loads(id)` com `ON DELETE CASCADE`.
- Portanto, o risco de perda de histórico identificado na auditoria está presente no catálogo remoto, não apenas no ficheiro de migration.

### Financeiro

- `payment_allocations.payment_intent_id` e `payment_allocations.order_id` usam `ON DELETE RESTRICT`.
- `authorized_payment_reconciliations.payment_intent_id` é único e `bank_credit_reference` é único.
- O índice de alocações impede duplicar a mesma combinação de intent, destinatário e tipo; existe também índice parcial único para comissão da plataforma por intent.

## Triggers observados

Em `pre_orders`:
- criação de carga após aceitação;
- cancelamento de carga após cancelamento da pré-compra;
- registo de eventos transacionais;
- notificações de criação/aceitação/alteração;
- consumo/libertação de reserva;
- proteção contra cancelamento durante entrega;
- validação de coordenadas e identidade.

Em `freight_loads`:
- sincronização de participantes;
- validação de evidência antes de entrega;
- validação de handover antes do trânsito;
- registo de eventos;
- notificação de motorista e fornecedor;
- email de alteração de estado;
- preservação da aprovação não bloqueante do fornecedor.

Em `payment_intents`:
- criação de alocações quando o intent passa a `succeeded`;
- bloqueio de pagamento antes da negociação do frete;
- proteção contra alteração do snapshot financeiro;
- sincronização do estado de pagamento da encomenda.

A existência de triggers não prova que todas as combinações de transições estejam corretas; cada transição e concorrência tem de ser exercitada por testes.

## Divergência do ledger de migrations

A lista remota inclui versões históricas com timestamps diferentes dos prefixos dos ficheiros versionados em Git (por exemplo, o catálogo remoto regista versões como `20261013084915` e `20261014095710`, enquanto os ficheiros atuais correspondentes têm prefixos diferentes). Esta situação já era conhecida na documentação de QA e continua a exigir reconciliação explícita.

**Não executar `db push`, reset, repair ou aplicação automática de migrations com base apenas na semelhança dos nomes.** Antes de qualquer DDL:
1. comparar cada versão remota com o ficheiro Git correspondente;
2. comparar o conteúdo efetivamente aplicado, quando recuperável, com o ficheiro versionado;
3. identificar migrations aplicadas sem ficheiro e ficheiros ausentes do ledger;
4. documentar divergências e decidir uma estratégia de replay reproduzível;
5. executar o replay apenas num PostgreSQL local/clone isolado e validar o estado final.

## Consequência para o desenho

O catálogo remoto confirma os bloqueios estruturais da auditoria estática:
- a carga continua ligada a uma única pré-compra;
- uma única proposta de motorista é representada pelos campos da carga;
- existe uma única evidência por carga;
- o QR da carga é persistente e independente da futura confirmação single-use;
- o histórico transacional tem FKs com cascade.

A evolução deverá ser aditiva e compatível:
- não remover imediatamente os campos antigos da carga;
- introduzir o novo modelo de propostas e relações carga–encomendas/paragens em paralelo;
- migrar dados existentes com mapeamento verificável;
- manter cada pagamento e alocação associado à encomenda correta;
- só retirar o fluxo antigo depois de backfill, compatibilidade, testes de concorrência e E2E aprovados.

## Resultado

<badge>Leitura concluída</badge>

O catálogo remoto foi consultado sem alterações. A auditoria estática e a auditoria do schema real apontam para as mesmas limitações de cardinalidade. O próximo passo seguro é reconciliar o ledger de migrations e reproduzir o schema localmente; só depois desenhar e testar a migration aditiva para propostas concorrentes e transporte agrupado.
