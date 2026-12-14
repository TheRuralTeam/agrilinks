# Auditoria do fluxo de pagamento faseado do Marketplace — 2026-12-14

**Estado: diagnóstico confirmado; nenhuma alteração de runtime ou produção aplicada.**

Repositório: `TheRuralTeam/agrilinks`  
Branch de trabalho: `fix/staged-marketplace-payment-flow-20261214`  
Base: `875cee8125621a2cce550c01abaee49a6149f62d` (PR #130, Draft)  
Projeto Supabase: AgriLink, PostgreSQL 17.6.1.

## 1. Objetivo comercial obrigatório

O marketplace deve suportar duas modalidades sem duplicar cobrança nem antecipar liquidações:

1. **Pagamento por etapas:** após o fornecedor confirmar disponibilidade e preço, o comprador paga a mercadoria. O crédito bancário é confirmado independentemente. Só então o stock fica reservado e a carga pode receber propostas de transporte. Após seleção da proposta e aprovação do fornecedor, o comprador paga o transporte. A liquidação ao fornecedor, motorista e plataforma permanece bloqueada até entrega, receção pelo comprador e reconciliação.
2. **Pagamento integral:** depois de existir proposta de transporte e o comprador aceitar o preço final, o comprador paga mercadoria + transporte numa única operação. O snapshot financeiro discrimina as componentes e as alocações internas permanecem bloqueadas até ao mesmo gate de entrega e reconciliação.

Um comprovativo do comprador não é crédito bancário confirmado. A seleção de proposta não é atribuição final. A declaração de entrega do motorista não é confirmação de receção do comprador.

## 2. Evidência observada no Supabase de produção (read-only)

Snapshot consultado em 2026-12-14:

| Objeto/estado | Resultado |
|---|---:|
| Pré-compras | 33 |
| Pré-compras `accepted` | 25 |
| Pré-compras `pending` | 7 |
| Pré-compras `rejected` | 1 |
| Pré-compras com `payment_status = unpaid` | 33 |
| Intenções de pagamento | 0 |
| Alocações de pagamento | 0 |
| Termos financeiros por pré-compra | 3 |
| Beneficiários payout | 3 |
| Destinatários de pagamento ativos | 1 |

A existência de um destinatário ativo não prova, por si só, que o destino cumpre todos os requisitos de elegibilidade, custódia e reconciliação. Não foram lidos nem registados dados bancários ou identificadores de beneficiários neste diagnóstico.

### 2.1 Bloqueio na criação de intenção

A função remota `public.create_authorized_recipient_payment_intent(uuid, uuid, uuid)` exige simultaneamente:

- pré-compra aceite e ainda `unpaid`;
- carga com motorista atribuído;
- cotação de transporte aprovada pelo motorista, comprador e fornecedor;
- preço de transporte positivo;
- termos financeiros configurados.

A intenção criada contém `product_gross + freight_gross` e um snapshot que já exige motorista, frete e comissões de ambas as componentes.

### 2.2 Bloqueio adicional por trigger

O trigger `trg_guard_order_payment_until_freight_agreed` chama `public.guard_order_payment_until_freight_agreed()` em INSERT/UPDATE de `payment_intents`. Para `order_payment`/ `p2p_payment`, exige pré-compra `accepted`, pagamento ainda `unpaid` e proposta de transporte aprovada por motorista, comprador e fornecedor.

Logo, mesmo uma alteração isolada à RPC de checkout não desbloquearia o pagamento da mercadoria antes do frete.

### 2.3 Alocações financeiras acopladas

A função remota `public.create_marketplace_payment_allocations()` é acionada quando uma intenção passa a `succeeded`. O contrato atual exige snapshot com produto, frete, fornecedor, motorista e ambas as comissões; cria de uma vez três alocações (fornecedor, motorista, comissão plataforma).

Este modelo serve apenas para o pagamento integral depois do frete aprovado. Não representa corretamente duas operações financeiras separadas e não deve ser reutilizado para fingir que um pagamento de mercadoria também pagou o transporte.

### 2.4 Bloqueio na negociação de transporte da branch PR #130

Na migration `20261213210000_competing_freight_proposals.sql`, as RPCs:
- `submit_freight_quote`;
- `select_freight_proposal`;
- `respond_to_freight_proposal`;

exigem `pre_orders.payment_status = 'unpaid'`. Isto impede o percurso faseado depois de a mercadoria ter sido paga e reconciliada. Remover simplesmente essa condição seria inseguro: a proposta deve depender de estado de pagamento da mercadoria confirmado por reconciliação independente, não de um valor genérico de status.

### 2.5 Atribuição legada e transições

Em produção continuam instalados o antigo trigger `trg_keep_supplier_freight_approval_nonblocking` e a RPC legada de proposta/atribuição. A branch PR #130 propõe removê-los e introduzir propostas concorrentes; a aplicação dessa migration precisa de ser coordenada com os guards forward-only já instalados. Não se deve aplicar apenas a parte das RPCs nem remover o guard atual.

## 3. Arquitetura alvo antes de escrever a migration

### 3.1 Estado comercial separado do estado financeiro

Não usar `pre_orders.payment_status` como máquina de estados completa. Introduzir estado explícito por componente e por modalidade, mantendo compatibilidade com os registos históricos:

- produto: intenção, comprovativo, crédito bancário reconciliado, reserva de stock;
- frete: proposta selecionada, aprovação do fornecedor, intenção, comprovativo, crédito bancário reconciliado;
- integral: snapshot final de produto + frete e uma única intenção do comprador.

As RPCs de escrita devem validar o estado autoritativo e a reconciliação correspondente, não aceitar valores enviados pelo cliente como prova.

### 3.2 Idempotência e referência bancária única

Cada componente paga deve ter:
- chave de idempotência;
- referência única da operação bancária;
- valor e moeda;
- destinatário autorizado congelado;
- timestamps de submissão, crédito bancário e reconciliação;
- actor de submissão e actor revisor distintos;
- snapshot imutável da componente e termos aplicáveis.

Reutilizar uma referência bancária numa intenção diferente deve falhar. Repetir a mesma chamada idempotente deve devolver a mesma operação, sem criar duplicados.

### 3.3 Alocações internas e liquidação

A modalidade faseada pode produzir intenções separadas de produto e frete, mas a liquidação continua coordenada:
- componente produto: valor bruto, comissão do fornecedor configurada, líquido do fornecedor;
- componente frete: valor bruto, comissão logística configurada, líquido do motorista;
- comissão plataforma discriminada, sem percentagens inventadas;
- alocações bloqueadas até confirmação de entrega, receção do comprador e reconciliação final;
- pagamento integral: uma intenção externa, várias componentes internas no mesmo snapshot.

Não marcar payout como pago apenas por criar a intenção ou por alterar o estado de uma alocação.

### 3.4 Stock e cancelamentos

O pagamento do produto só reserva stock depois do crédito bancário independente. A reserva deve ser exclusiva, expirar por política explícita e ser libertada/estendida por RPC auditável. Cancelamento, rejeição de propostas, desistência do motorista, expiração e reembolso não podem deixar stock reservado ou fundos libertados indevidamente.

### 3.5 Compatibilidade

- Preservar pré-compras e intenções antigas sem reclassificar histórico.
- Não converter automaticamente os 33 registos atuais nem criar pagamentos retroativos.
- Não reutilizar `purpose = order_payment` com semânticas incompatíveis sem snapshot/versão de contrato explícitos.
- Definir uma versão de snapshot e uma chave de etapa/componentes.
- Manter o fluxo de pagamento integral funcional enquanto se introduz o faseado.
- Manter as proteções de atribuição de motorista e os estados logísticos independentes.

## 4. Trabalho obrigatório antes de aplicar

1. Mapear o contrato completo de checkout atual, as chamadas UI, o trigger de sincronização de pagamento, a reserva de stock, a reconciliação administrativa e as funções de release.
2. Definir o esquema de dados e a máquina de estados por componente, com transições permitidas e invariantes.
3. Criar migration forward-only sem editar migrations já aplicadas; rever dependências e grants.
4. Adicionar testes SQL runtime para:
   - pagamento de produto antes de propostas;
   - tentativa de proposta antes do crédito reconciliado (deve falhar);
   - proposta após crédito reconciliado (deve funcionar);
   - frete só pagável após seleção e aprovação;
   - pagamento integral com preço final congelado;
   - duplicação de intenção/referência bancária;
   - divergência de valor/moeda/destinatário;
   - prova do comprador sem crédito bancário (não avança);
   - entrega unilateral sem confirmação do comprador (não liquida);
   - reembolso/cancelamento/expiração e reserva;
   - repetição idempotente e concorrência.
5. Atualizar serviços, tipos, UI e notificações para refletir estados verdadeiros, sem dados simulados.
6. Executar clean replay, testes de integração, type-check, lint e build no SHA final.
7. Comparar schema/trigger/policies/grants de produção e testar restore isolado.
8. Só então preparar uma sequência de migrations individuais, com snapshots e rollback operacional.

## 5. Decisão

**Bloqueio P0 confirmado:** o contrato financeiro atual só permite checkout depois de frete aprovado e não suporta pagamento faseado. O PR #130 também mantém a negociação de propostas dependente de `unpaid`, pelo que ainda não implementa o fluxo comercial aprovado.

**Nenhuma alteração foi aplicada ao Supabase de produção. Nenhuma migration, RPC, trigger, alocação, pagamento ou beneficiário foi alterado durante esta auditoria.**

A próxima implementação deve ser uma alteração coordenada de backend + testes + serviços/UI, e não um relaxamento isolado de condições SQL.
