# Auditoria do ciclo completo de compra, pagamento e entrega — 29-11-2026

> Escopo: comprador → pré-compra → aprovação do fornecedor → pagamento → recolha → transporte → entrega → confirmação do comprador → liquidação. Esta auditoria inicial foi feita em leitura na produção e no GitHub. Não foram alterados dados, políticas, migrations, funções, Edge Functions ou configurações de produção.

## Decisão de negócio confirmada

O modelo de confirmação escolhido é **híbrido**:
1. confirmação automática por integração real com um banco/provedor, usando autenticação e validação de evento/estado;
2. validação administrativa alternativa quando a confirmação automática não estiver disponível.

Um comprovativo enviado pelo comprador é apenas uma declaração de pagamento e nunca deve, sozinho, marcar a transação como paga. A libertação ao fornecedor e ao motorista só pode ocorrer após a confirmação financeira e as condições de entrega correspondentes.

## Ambiente e evidência observada

- Supabase: projeto AgriLink `oqcrfqtlfqwrxxmsjpaf`, estado `ACTIVE_HEALTHY`, PostgreSQL 17.6.1.005, região `sa-east-1`.
- Ledger remoto: inclui migrations até `20261126234207`; as migrations de gestão de destinatários bancários estão registadas no banco.
- Snapshot operacional: 12 pré-compras (7 aceites, 4 pendentes, 1 rejeitada); todas com `payment_status = unpaid`. Existem 6 cargas (4 `accepted`, 2 `available`).
- No momento da consulta: 0 `payment_intents`, 0 `payment_attempts`, 0 `payment_allocations`, 0 `payment_webhook_events`, 0 `freight_settlements`, 0 eventos de carga e 0 posições GPS/histórico.
- Existe 1 destinatário bancário oficial registado; está inactivo e não verificado. Nenhuma coordenada bancária foi incluída neste documento.
- Os três registos em `payment_providers` estão desactivados. O `paymentProviderRegistry` versionado em `main` inicializa uma lista vazia de adaptadores. O endpoint de webhook tem validação de assinatura/evento e persistência idempotente, mas não há adaptador de provedor registado para produzir confirmações automáticas.
- Nenhuma alteração foi aplicada ao Supabase durante esta auditoria.

## Achados críticos

### P0 — Não existe destino oficial activo para o checkout bancário
A tabela `payment_authorized_recipients` tem um registo, mas está inactivo e sem verificação. A função de checkout devolve apenas destinatários activos, verificados, não arquivados e dentro do limite do montante. Consequência: não há destino bancário elegível para o comprador no estado actual.

**Acção:** rever o fluxo de Administração já proposto na PR #77, corrigir a autorização de acesso às coordenadas, verificar o destino por procedimento independente e só então activar. Não activar nem preencher dados bancários por suposição.

### P0 — Confirmação automática ainda não está operacional
O webhook genérico valida a assinatura através do adaptador, compara montante/moeda e trata eventos repetidos. Porém, a registry de `main` está vazia e todos os provedores estão desactivados.

**Acção:** implementar e testar um adaptador apenas depois de identificar o banco/provedor, contrato API, mecanismo de assinatura/autenticação, consulta de estado, moeda, ambiente de testes e credenciais. Segredos devem ser configurados directamente no ambiente seguro da Edge Function, nunca no frontend ou no chat. Até lá, manter a via automática desactivada e usar a validação administrativa.

### P0 — Política de leitura de cargas demasiado permissiva
A política `Authenticated can view freight loads` está aplicada a `authenticated` com expressão `USING (true)`. Isto permite a qualquer utilizador autenticado consultar todas as cargas e os campos expostos pela tabela, em paralelo com políticas específicas de participantes.

**Acção:** rever a PR #68 (`fix(security): restrict freight-load visibility and protect QR tokens`) e os consumidores reais antes de integrar. Testar comprador, fornecedor, motorista atribuído, criador/Admin e utilizador autenticado sem relação. A política ampla não deve permanecer como fallback.

### P0 — A liquidação actual não cobre o pagamento integral do produto + frete
A função actual `create_freight_settlement_if_ready` cria apenas um registo de liquidação do frete para o motorista e comissão AgriLink, após quatro confirmações. Não cria alocações de pagamento para fornecedor e motorista a partir do valor total do pedido. A tabela `payment_allocations` existe, mas estava vazia no snapshot.

**Acção:** rever a reconciliação da PR de compra/entrega/pagamentos e provar uma única alocação contabilística do total recebido: valor do fornecedor, frete do motorista e comissão AgriLink, com estados de retenção/libertação, idempotência e trilho de auditoria. Não confundir a liquidação de frete existente com escrow integral do pedido.

### P0 — A transição para entrega pode não satisfazer o predicado de liquidação
A função actual `advance_freight_load_status(..., 'delivered')` actualiza `delivered_at`, mas não preenche `driver_delivery_confirmed_at`. A função de liquidação exige esse campo, além da confirmação do fornecedor, recolha do motorista e recepção do comprador. A PR #80 corrige o registo, mas continua pendente de teste isolado e E2E.

**Acção:** rever/testar a PR #80; tornar a criação da liquidação transaccional, idempotente e explicitamente condicionada a pagamento confirmado, entrega concluída e todas as evidências exigidas.

### P1 — Acesso administrativo às coordenadas bancárias não está pronto
A PR #77 documenta que o mecanismo de aprovação por duas pessoas ainda não está implantado em produção. A revisão reporta que o pedido aceita uma chave de aprovador fornecida pelo cliente sem a vincular de forma segura à identidade autenticada do segundo aprovador; o cabeçalho de IP esperado não é demonstrado como disponível no RPC browser; `x-client-info` e rota não previsível não são factores de autenticação.

**Acção:** não reutilizar esse gate tal como está. Implementar confirmação por duas identidades autenticadas distintas no servidor, desafio com expiração e uso único, trilho de auditoria e verificação de entrega dos e-mails. O IP pode ser sinal de risco, nunca prova de identidade nem valor confiado enviado pelo cliente.

### P1 — Fluxo P2P não é o mesmo que pagamento ao beneficiário oficial AgriLink
As tabelas `p2p_*` representam operações entre comprador e beneficiários P2P. A função `confirm_p2p_payment_received` move a operação para revisão e a conclusão administrativa marca a intenção como sucedida. Este fluxo não deve ser confundido com o destino bancário oficial AgriLink nem usado para simular confirmação bancária.

### P1 — RLS e performance
Os Security Advisors assinalam políticas permissivas duplicadas em tabelas de negócio, incluindo `orders`, `pre_orders`, `transactions`, `wallets`, `users` e `notifications`, além de tabelas com RLS activo sem policies (algumas podem ser tabelas internas protegidas por grants). O advisor de performance reporta 58 chaves estrangeiras sem índice de cobertura. Corrigir por domínio, após validar grants, policies, chamadas RPC e consumidores; não apagar policies em lote.

### P1 — Tracking mobile e web têm contratos diferentes
A app mobile importada usa `freight_tracking_locations` e `update_freight_tracking_location`; o web usa `freight_load_locations`, histórico e `record_freight_load_location`/RPC batch. É necessário unificar escrita, timestamp de captura, idempotência, estado da carga, retenção offline e autorização por participante.

## Pull requests e branches a rever (não integradas por esta auditoria)

- [PR #68 — restringir leitura de cargas e proteger QR](https://github.com/TheRuralTeam/agrilinks/pull/68): prioridade de segurança; continua sujeita a testes de perfis e rollout QR em fases.
- [PR #77 — gestão de destinatários bancários no Admin](https://github.com/TheRuralTeam/agrilinks/pull/77): backend/migrations já existem em produção, mas UI e gate de duas pessoas não estão prontos para integrar sem corrigir o desenho de autenticação.
- [PR #75 — evidências de entrega e recibo](https://github.com/TheRuralTeam/agrilinks/pull/75): migration e UI não aplicadas à produção; rever dependências e testes.
- [PR #80 — confirmação do motorista para liquidação](https://github.com/TheRuralTeam/agrilinks/pull/80): correcção necessária, ainda sem rollout.
- [Branch de reconciliação](https://github.com/TheRuralTeam/agrilinks/tree/reconcile/purchase-delivery-proof-main-20261124): 19 commits à frente e 48 atrás de `main`; não fazer merge integral.
- [Branch mobile/tracking](https://github.com/TheRuralTeam/agrilinks/tree/feat/integrate-driver-gps-tracking): 10 commits à frente e 3 atrás de `main`; manter separada e reconciliar selectivamente.

## Sequência de implementação

1. Corrigir isolamento de leitura de `freight_loads` e validar RLS por perfil.
2. Consolidar o estado do pedido e a caixa de entrada do fornecedor; testar criação, notificação, aceitação/rejeição e visibilidade do comprador.
3. Fechar a gestão Admin do destinatário oficial, com autenticação forte e duas identidades distintas para verificação/activação; validar conta bancária fora da aplicação.
4. Consolidar a intenção de pagamento e os dois caminhos de confirmação: webhook automático real e revisão administrativa. Rejeitar divergência de montante/moeda, duplicados, referência reutilizada e eventos fora de ordem.
5. Implementar ledger/alocações de produto, frete e comissão; manter fundos retidos até às condições de entrega.
6. Consolidar handover fornecedor→motorista, confirmação do motorista, localização, prova de entrega e confirmação do comprador.
7. Unificar API/SQL de tracking web e mobile, incluindo fila offline com limites, timestamp original, backoff, idempotência e fim do tracking activo após entrega.
8. Testar libertação de fundos e liquidação uma única vez; testar cancelamento, disputa, pagamento parcial/duplicado, webhook repetido, ausência de rede e resposta ambígua.
9. Executar CI, testes SQL/pgTAP, E2E por perfil e testes físicos Android. Só depois abrir PR final e preparar Preview.
10. Produção: migration compatível em fases, deployment verificado pelo responsável com acesso Vercel, smoke tests e E2E com registo de SHA/URL/logs.

## Critérios de aceitação

- Nenhum pedido passa a pago por comprovativo ou acção do cliente.
- Só um webhook validado ou Admin autorizado pode confirmar recebimento real.
- Montante e moeda correspondem exactamente à intenção, pré-compra e frete.
- Repetições de webhook, RPC e sincronização offline não duplicam movimentos.
- O fornecedor vê e responde à pré-compra; o comprador vê o estado.
- A carga só inicia trânsito depois da prova de handover e confirmação do motorista.
- GPS só é visível aos participantes autorizados e termina como tracking activo após a entrega.
- A prova de entrega e a recepção do comprador ficam registadas.
- Fornecedor e motorista só recebem a respectiva alocação após todos os requisitos.
- Admin consegue auditar pagamentos, destinatários, entregas e liquidações.
- CI e testes por perfil passam; Preview validado antes de Production.

## Limites desta etapa

- Esta é a auditoria inicial baseada no código de `main`, PRs abertas, ledger e consultas read-only à produção.
- Não foi escolhida ainda uma API bancária/provedor para a confirmação automática; não há adaptador activo.
- Não foram configuradas credenciais nem coordenadas bancárias.
- Não foram executados testes com dinheiro real, testes E2E em contas reais, build Android ou deployment Vercel.
- A branch desta tarefa foi criada a partir da `main`; nenhuma PR foi integrada e a produção permanece inalterada.
