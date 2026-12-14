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


## 6. Segunda auditoria read-only: reserva de stock e confirmação

Consulta direta ao catálogo e às definições das funções em produção, 2026-12-14:

### 6.1 Expiração de reservas é atualmente um no-op

A função `public.expire_marketplace_reservations()` devolve sempre `0` e não expira nem liberta qualquer reserva. Isto é um bloqueio operacional P0: reservas expiradas podem permanecer sem um mecanismo funcional de limpeza. Não executar a função como se fosse um processo de expiração válido.

### 6.2 Consumo de reserva está acoplado à aceitação comercial

O trigger `trg_consume_marketplace_reservation` chama `consume_marketplace_reservation()` quando o pedido passa para `accepted` ou `completed` e `stock_reserved=true`. A função reduz `products.reserved_quantity`, limpa `stock_reserved` e `reservation_expires_at`.

Isto precisa de ser reconciliado com o requisito aprovado: a reserva efetiva só deve ser criada após confirmação independente do pagamento da mercadoria, não apenas por aceitação do fornecedor. A nova implementação deve separar:
- stock disponível;
- stock reservado, com expiração;
- stock consumido/expedido;
- stock libertado por cancelamento/expiração.

Não alterar este trigger isoladamente: é necessário auditar o fluxo que incrementa `reserved_quantity` e `products.quantity`, os cancelamentos e a expedição, para não duplicar nem perder unidades.

### 6.3 Confirmação bancária já tem base estruturada, mas está presa a pagamento integral

A RPC `admin_confirm_authorized_recipient_payment`:
- exige `assert_payment_admin()`;
- exige referência bancária, valor, moeda, destinatário, data de crédito e evidência;
- impede o pagador de rever o próprio pagamento;
- cria reconciliação única por intenção e referência bancária globalmente única;
- marca a intenção como `succeeded` e a pré-compra como `paid`.

A confirmação independente está corretamente representada em princípio, mas a RPC pressupõe uma única intenção `order_payment` com snapshot de produto + frete e escreve diretamente `pre_orders.payment_status='paid'`. Para suportar duas etapas, o resultado da reconciliação deve atualizar a componente correta (produto ou frete) sem declarar a compra inteira paga prematuramente.

### 6.4 Trigger de alocações e release dependem de um snapshot combinado

`create_marketplace_payment_allocations()` exige supplier, driver, product gross, freight gross e as duas comissões. Cria as três alocações após sucesso da intenção. A RPC `admin_release_marketplace_allocations_after_delivery(uuid)` exige três alocações, uma intenção reconciliada cujo snapshot corresponda à carga, e confirmação de receção do comprador.

O gate de release é rigoroso para o modelo combinado, mas a implementação por etapas deve produzir o mesmo conjunto consolidado de alocações sem depender de uma única intenção externa. O release deve reconciliar a soma das componentes de pagamento e bloquear release parcial, duplicado ou divergente.

### 6.5 Notificações e criação da carga começam na aceitação

Em produção, `create_freight_load_for_accepted_pre_order()` cria a carga imediatamente após aceitação do fornecedor. A notificação de motoristas está associada ao INSERT de `freight_loads`. A nova sequência deve manter a carga em estado não despachável enquanto o pagamento da mercadoria não estiver reconciliado e o stock não estiver reservado. A publicação das propostas deve ocorrer apenas depois desses gates.

## 7. Novos critérios de aceitação P0

- `expire_marketplace_reservations()` só pode devolver reservas realmente expiradas e libertadas; a operação deve ser idempotente e concorrente-segura.
- A aceitação do fornecedor não pode consumir stock nem iniciar procura pública de motorista antes da reconciliação da mercadoria.
- A confirmação da componente produto não pode marcar o frete como pago.
- A confirmação do frete não pode criar nova reserva de produto.
- Uma intenção combinada tem de congelar o valor final e as duas componentes antes da submissão.
- O release pós-entrega tem de localizar e reconciliar todas as intenções/componentes da compra, verificar a soma, e libertar exatamente as três alocações uma única vez.
- Cancelamento e expiração devem libertar stock apenas se ainda estiver reservado; não podem alterar pagamentos já reconciliados nem marcar reembolsos como executados sem evidência bancária.


## 8. Confirmação adicional do catálogo remoto e limites operacionais sem custo

O utilizador não autorizou custos adicionais. Por isso, não foi criada uma Supabase Development Branch nem qualquer recurso faturável. O trabalho continua limitado a GitHub e consultas read-only ao projeto existente. Não criar projetos, branches Supabase, compute adicional ou serviços pagos sem nova autorização.

### 8.1 Definições remotas confirmadas

A leitura de `pg_get_functiondef` em produção confirmou:

- `expire_marketplace_reservations()` contém apenas `RETURN 0`; não existe expiração efetiva.
- `consume_marketplace_reservation()` reduz `products.reserved_quantity` e limpa a reserva quando `pre_orders.status` transita para `accepted` ou `completed`, desde que `stock_reserved=true`.
- `guard_order_payment_until_freight_agreed()` exige carga com motorista e as três aprovações de cotação para qualquer intenção `order_payment`/ `p2p_payment` associada à pré-compra.
- `create_marketplace_payment_allocations()` só processa uma intenção `order_payment` com snapshot completo de produto + frete, e cria seller/driver/platform_fee no mesmo evento de sucesso.
- `admin_confirm_authorized_recipient_payment(...)` aceita apenas `provider_id='agrilink_authorized_recipient'`, `purpose='order_payment'`, estado `processing`, snapshot completo e referência do comprador; depois marca a pré-compra inteira como `paid`.
- `sync_order_payment_status()` marca `orders.payment_status='paid'` com base no sucesso de uma única intenção associada a `order_id`. É necessário substituir a semântica por soma reconciliada das componentes, sem assumir que uma intenção representa o total da compra.

### 8.2 Estrutura de dados observada

- `payment_intents` contém `financial_snapshot`, `purpose`, `idempotency_key`, `pre_order_id`, `status`, `amount`, `currency` e timestamps.
- `pre_orders` contém `payment_status`, `stock_reserved` e `reservation_expires_at`, mas não tem estados independentes de produto/frete.
- `products` contém `quantity` e `reserved_quantity`.
- `authorized_payment_reconciliations` tem `payment_intent_id UNIQUE` e `bank_credit_reference UNIQUE`, pelo que já impede reutilização de uma referência bancária e reconciliação duplicada por intenção.
- `payment_allocations` tem `payment_intent_id` obrigatório e não tem, na estrutura consultada, uma chave explícita para agregar várias intenções na mesma compra.
- Não foi encontrada relação `marketplace_stock_reservations`; não assumir que existe um ledger dedicado de reservas.

### 8.3 Grants das funções consultadas

- `admin_confirm_authorized_recipient_payment`: executável por `authenticated` e `service_role`; a autorização efetiva depende de `assert_payment_admin()`.
- `expire_marketplace_reservations` e `consume_marketplace_reservation`: sem EXECUTE para `anon` e `authenticated`; EXECUTE para `service_role`.
- Não expor as funções de manutenção de stock diretamente aos clientes. A nova API deve validar actor, estado e autorização, e executar mudanças atómicas com auditoria.

### 8.4 Plano de execução compatível com a restrição de custo

1. Continuar a auditoria e desenho de contrato usando GitHub e SQL estritamente read-only.
2. Não escrever migrations à mão nem inventar timestamps. O skill Supabase exige gerar o ficheiro com `supabase migration new`; o repositório não está montado num ambiente local nesta sessão, e não há uma branch Supabase gratuita confirmada.
3. Antes de escrever uma migration, obter acesso a um ambiente local gratuito com o repositório e Supabase CLI, ou executar o fluxo de desenvolvimento local no computador do utilizador. Não substituir teste isolado por aplicação experimental em produção.
4. Depois de criada localmente, submeter a migration e testes à branch GitHub; executar CI/clean replay; rever diff estrutural; manter produção intacta.
5. Se o clean replay ou os testes runtime não puderem ser executados, marcar a implementação como não validada e não publicar.

### 8.5 Matriz mínima de testes runtime

| Cenário | Resultado obrigatório |
|---|---|
| Pagamento de produto antes de existir motorista | Permitido, após aceitação e preço/disponibilidade do fornecedor |
| Comprovativo do comprador sem crédito confirmado | Não altera estado financeiro nem reserva stock |
| Crédito do produto reconciliado | Reserva stock atomicamente e ativa procura de propostas |
| Proposta antes do produto reconciliado | Rejeitada |
| Proposta após produto reconciliado | Permitida; preço/condições ficam versionados |
| Pagamento do frete antes da proposta aceite | Rejeitado |
| Pagamento integral antes de frete congelado | Rejeitado |
| Pagamento integral depois de frete aceite | Uma intenção externa com duas componentes imutáveis |
| Repetição da mesma chave de idempotência | Devolve a mesma intenção |
| Mesma referência bancária noutra intenção | Rejeitada |
| Valor/moeda/destinatário divergente | Reconciliação rejeitada |
| Expiração concorrente da reserva | Só uma execução liberta stock; repetição não altera quantidades |
| Cancelamento antes do crédito | Liberta apenas reserva existente; sem refund fictício |
| Cancelamento depois do crédito | Exige fluxo de reembolso auditado; não declara refund pago sem evidência |
| Motorista declara entrega sem receção do comprador | Alocações continuam bloqueadas |
| Comprador confirma receção com divergência | Abre disputa; não liberta fundos automaticamente |
| Entrega e reconciliação de todas as componentes | Exatamente três alocações consolidadas; release idempotente |
| Duas componentes reconciliadas parcialmente | Nenhum payout libertado |
| Repetição do release | Não cria nem paga duplicados |

**Estado após esta auditoria:** diagnóstico remoto reforçado; nenhum DDL/DML, migration, pagamento, reserva, deployment ou recurso pago foi criado. A implementação funcional e o clean replay continuam pendentes de ambiente local gratuito com o repositório e Supabase CLI.


## 9. Auditoria do contrato frontend — checkout e acompanhamento

Leitura do código da branch de trabalho, sem alterar comportamento:

### 9.1 Serviço de checkout atual

Ficheiro: `src/features/marketplace/marketplaceCheckoutService.ts`.

- `MarketplaceCheckoutSummary` expõe apenas totais de produto/frete, total, moeda, `payment_ready` e motivo. Não expõe modalidade de pagamento, estado independente de cada componente, versão do snapshot ou prazo de reserva.
- `createAuthorizedRecipientPaymentIntent(preOrderId, recipientId)` cria uma única intenção através de `create_authorized_recipient_payment_intent`; não recebe componente (`product`, `freight` ou `combined`) nem uma chave de etapa.
- A chave de idempotência é atualmente indexada por pré-compra + destinatário/provider. Não distingue pagamento de mercadoria de pagamento de transporte. Reutilizar o mesmo âmbito para duas etapas produziria colisão semântica; não adaptar o frontend antes do contrato SQL novo.
- A submissão de comprovativo é ligada a uma intenção única. Não existe no serviço uma representação tipada da reconciliação parcial de componentes.
- `confirmFreightReceipt` confirma a receção logística, mas o serviço não apresenta um contrato de reconciliação consolidada de múltiplas intenções para liquidação.

### 9.2 Histórico e checkout do comprador

Ficheiro: `src/pages/MyPurchases.tsx`.

- O tipo `Purchase` lê `payment_status` como estado financeiro único; não lê estados independentes de produto e frete nem a modalidade escolhida.
- `openPaymentOptions` carrega resumo e destinatários autorizados em paralelo, sem selecionar um fluxo de pagamento por componente.
- `createPayment` cria uma única intenção para a pré-compra. Não há ação distinta para pagar mercadoria e depois frete, nem checkout integral explicitamente identificado.
- Os indicadores do histórico classificam compras por `payment_status === 'paid'`; não conseguem representar produto pago/frete pendente ou reconciliação parcial.
- A confirmação de receção está ligada ao fluxo de transporte, mas a interface não expõe o estado consolidado das componentes financeiras nem a razão de um payout permanecer bloqueado.
- A leitura do histórico usa `pre_orders`, `freight_loads`, propostas e evidências; erros de consulta de propostas/evidências precisam de estados de falha distintos e não podem ser confundidos com ausência de propostas/evidências.

### 9.3 Impacto e decisão de implementação

O frontend atual implementa um checkout de intenção única e não suporta ainda o contrato comercial aprovado de pagamento faseado/integral. Não é seguro acrescentar apenas um seletor visual: o serviço, os tipos Supabase, as RPCs, a reconciliação administrativa, as alocações e o histórico têm de partilhar o mesmo identificador de componente e snapshot imutável.

A implementação frontend deve aguardar o contrato backend versionado e incluir:
1. modalidade `staged` ou `combined` persistida no servidor;
2. estados separados de produto e frete, derivados de reconciliações e não de inputs do browser;
3. idempotência independente por componente, com reutilização segura em retry;
4. instruções e comprovativos ligados à intenção/componente correta;
5. resumo financeiro que discrimine valores congelados e pendências;
6. estados de reserva, expiração, disputa, receção e liquidação;
7. realtime/refetch que atualize todos os participantes sem avançar estados comerciais ou financeiros por efeito colateral.

**Conclusão desta passagem:** o bloqueio não é apenas SQL. O contrato de frontend atual também é de intenção única. Não foi feita alteração funcional nesta passagem, nem foi criado um commit de código de runtime.


## 10. Confirmação adicional dos bloqueios no contrato SQL existente

Leitura direta de `supabase/migrations/20261130100000_financial_p0_reconciliation_and_snapshot.sql` confirma que as limitações não são apenas de apresentação:

1. `get_marketplace_checkout_summary(uuid)` só abre checkout quando a encomenda está aceite, ainda tem `payment_status='unpaid'`, existe carga com motorista e as três aprovações do frete estão concluídas. Portanto, não permite pagar o produto antes de existir motorista/proposta aceite.
2. `get_marketplace_payment_recipients(uuid)` repete o mesmo gate de motorista/frete aprovado e calcula o limite do destinatário sobre o total combinado.
3. `create_authorized_recipient_payment_intent(uuid,uuid,uuid)` não recebe modalidade nem componente. Cria uma intenção `purpose='order_payment'` cujo montante é produto + frete e cujo snapshot contém ambos, além das duas comissões. Não pode representar pagamento de produto isolado nem pagamento posterior do frete.
4. `admin_list_pending_manual_payment_reconciliations()` lista apenas `purpose='order_payment'`; a confirmação administrativa exige o valor total da intenção e reconcilia a intenção inteira. Não existe nesta interface uma reconciliação parcial de componentes.
5. O snapshot financeiro congela o destinatário, produto, fornecedor, motorista, carga, montantes e comissões. Esta imutabilidade é útil e deve ser preservada; a nova arquitetura deve criar snapshots por componente ou um snapshot combinado com subcomponentes explícitos, sem editar retroativamente intenções já emitidas.

### Consequência técnica

Não é seguro corrigir isto removendo o gate de frete ou mudando apenas `payment_status`. A alteração precisa de uma máquina de estados financeira por componente, com:
- identificador e chave de idempotência por componente;
- reconciliação bancária única por intenção e referência;
- reserva de stock acionada exclusivamente pela reconciliação do produto;
- elegibilidade de propostas dependente do produto reconciliado;
- frete cobrado apenas após proposta aceite, salvo modalidade combinada;
- alocações consolidadas por compra, mas ligadas a cada componente reconciliado;
- payout bloqueado até entrega confirmada, ausência de disputa e reconciliação de todos os componentes exigidos.

**Gate de segurança mantido:** não alterar estas RPCs em produção e não introduzir uma migration de substituição sem clean replay e testes de concorrência/rollback no ambiente local.
