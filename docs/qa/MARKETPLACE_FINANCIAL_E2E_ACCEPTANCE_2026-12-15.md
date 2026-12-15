# AgriLink — matriz de aceitação do Marketplace, pagamentos e entrega

**Data:** 15-12-2026  
**Âmbito:** Web, Supabase, Marketplace, pagamentos, stock, transporte, reconciliação e payouts.  
**Estado inicial:** não certificado E2E em produção.

## 1. Objectivo

Definir testes reproduzíveis para demonstrar que uma venda pode percorrer o ciclo comercial, financeiro e logístico sem:
- reservar stock prematuramente;
- aceitar comprovativo como crédito bancário;
- criar allocations duplicadas;
- libertar fundos antes da entrega;
- permitir bypass por RPC antiga;
- expor dados bancários ou históricos entre utilizadores.

Executar primeiro com fixtures e contas sandbox. Qualquer operação financeira real exige autorização separada.

## 2. Modelo de estados

| Dimensão | Estados / eventos | Regra |
|---|---|---|
| Comercial | pré-compra, aceite, rejeitado, cancelado, concluído | Não confirma pagamento por si só |
| Financeira | intenção, declaração, crédito confirmado, reconciliado, alocado, payout | Crédito só após validação bancária independente |
| Logística | atribuído, recolhido, trânsito, entregue, recebido | Entrega exige evidência e actor autorizado |

Não colapsar estes estados num único `status`. Registar eventos independentes e correlacionáveis.

## 3. Matriz de testes

| ID | Cenário | Resultado esperado | Evidência |
|---|---|---|---|
| PRE-01 | Criar pré-compra válida | Pedido criado; nenhuma reserva; quantidades de produto inalteradas | SELECT antes/depois e evento |
| PRE-02 | Pré-compra inválida / produto inactivo | Rejeição pelo backend | Código de erro e ausência de escrita |
| PRE-03 | Tentar definir expiração temporal incompatível | Contrato impede expiração automática | Teste SQL |
| PRE-04 | Fornecedor aceita/rejeita | Estado comercial persistido; sem confirmação financeira | E2E por perfis |
| STK-01 | Crédito confirmado e stock suficiente | Reserva atómica; apenas uma operação por intent | Teste runtime concorrente |
| STK-02 | Crédito confirmado e stock insuficiente | Reconciliação registada; intent bloqueado; sem allocations e sem estado pago | Teste SQL/runtime |
| STK-03 | Stock divergente de reservas históricas | Bloqueio auditável; sem correcção silenciosa | Fixture com divergência |
| STK-04 | Repetir a mesma evidência bancária | Idempotência; sem reserva/alocação duplicada | Repetição e contagens |
| STK-05 | Dois intents disputam o último stock | Apenas um reserva; outro fica bloqueado sem oversell | Teste concorrente |
| STK-06 | Cancelar pedido sem reserva real | Não decrementa stock nem liberta quantidade inexistente | Contagens antes/depois |
| STK-07 | Cancelar pedido com reserva real | Liberta exactamente a reserva pertencente ao pedido | Contagens e ledger |
| PAY-01 | Comprador submete comprovativo | Estado continua pendente de crédito bancário | E2E + SELECT |
| PAY-02 | Actor sem `manage_payments` tenta reconciliar | Negado no servidor | Teste ACL/RPC |
| PAY-03 | Revisor confirma referência inexistente | Negado; sem allocations | Teste negativo |
| PAY-04 | Referência bancária já usada noutra intenção | Rejeitada por unicidade/idempotência | Teste duplicado |
| PAY-05 | Valor/moeda/conta não correspondem | Reconciliação recusada | Testes de mismatch |
| PAY-06 | Actor que configurou conta tenta auto-verificar | Negado por separação de funções | Teste de actor |
| PAY-07 | Alterar titular/IBAN/conta depois de verificada | Verificação anterior invalidada; destino suspenso | Teste runtime |
| PAY-08 | Gateway/webhook recebe purpose desconhecido | Rejeição explícita; nunca convertido em depósito genérico | Teste de allow-list |
| ALC-01 | Crédito válido reconciliado | Exactamente três allocations conforme snapshot | Contagem por intent/tipo |
| ALC-02 | Repetir confirmação bancária | Nenhuma allocation adicional | Teste idempotência |
| ALC-03 | Stock insuficiente após crédito | Zero allocations; intent bloqueado | Teste de contrato |
| ALC-04 | Tentar libertar antes da entrega | Negado | Teste de autorização e estado |
| LOG-01 | Motorista não elegível submete proposta | Negado pelo backend, mesmo chamando RPC directamente | Teste RPC negativo |
| LOG-02 | Motorista elegível aceita carga | Atribuição única, auditada e autorizada | E2E |
| LOG-03 | Entrega sem evidência obrigatória | Transição para entregue recusada | Teste runtime |
| LOG-04 | Evidência inválida ou de outro actor | Recusada; sem alteração de estado | Teste RLS/RPC |
| LOG-05 | Confirmação de recepção do comprador | Evento logístico persistido; não substitui reconciliação | E2E |
| PAYOUT-01 | Libertar após todos os gates | Transição idempotente e auditada | Teste runtime |
| PAYOUT-02 | Payout com beneficiário não verificado | Negado | Teste ACL |
| PAYOUT-03 | Repetir payout/release | Sem duplicação de transferência ou ledger | Idempotency key |
| HIST-01 | Apagar pré-compra com ledger | Hard delete bloqueado ou soft delete auditado | Teste runtime |
| HIST-02 | Apagar encomenda/carga com eventos | Histórico preservado; FK/guard impede cascade destrutivo | Teste SQL |
| SEC-01 | Comprador consulta pedido de outro comprador | Sem acesso | Teste RLS |
| SEC-02 | Fornecedor consulta pedido de outro fornecedor | Sem acesso | Teste RLS |
| SEC-03 | Utilizador não autorizado consulta dados bancários | Sem dados sensíveis | Teste RLS/UI |
| SEC-04 | Utilizador chama RPC SECURITY DEFINER directamente | Autorização do servidor é aplicada | Teste ACL |
| UI-01 | Actualizar página após transição | Estado persistido e consistente | Browser E2E |
| UI-02 | Duplo clique/retry de rede | Uma única operação; UI apresenta resultado real | Browser E2E |
| UI-03 | Falha de rede durante confirmação | Estado não fica falsamente concluído; retry seguro | Browser E2E |
| UI-04 | Perfis comprador/fornecedor/motorista/admin/financeiro | Cada papel vê apenas acções e dados permitidos | Browser E2E |

## 4. Fluxo E2E de referência

1. Criar produto de teste com quantidade controlada.
2. Comprador autenticado cria pré-compra.
3. Confirmar que stock reservado e quantidade não mudaram.
4. Fornecedor autenticado aceita o pedido.
5. Motorista elegível apresenta/aceita proposta de transporte conforme regras aprovadas.
6. Comprador recebe instruções do destino institucional elegível e cria intenção idempotente.
7. Comprador submete referência/comprovativo; estado permanece sem confirmação de crédito.
8. Revisor financeiro distinto consulta o banco sandbox/extracto de teste e reconcilia conta, referência, valor e moeda.
9. Backend confirma crédito e tenta reservar stock atomicamente.
10. Verificar as três allocations e que permanecem bloqueadas.
11. Motorista regista recolha/handover e eventos de trânsito.
12. Registar evidência de entrega.
13. Comprador confirma recepção.
14. Revisor autorizado executa release; verificar idempotência e auditoria.
15. Registar payouts separados do fornecedor e motorista, com referência e evidência de sandbox.
16. Confirmar que todos os perfis consultam estados coerentes e que não existe exposição cruzada.

O teste tem de cobrir também o ramo de stock insuficiente após confirmação bancária. Nesse caso, a reconciliação do crédito fica registada, o intent permanece bloqueado e não há allocations nem marcação de pagamento concluído até a divergência ser resolvida e o fluxo retomado de forma segura.

## 5. Pré-condições de execução

- migrations reproduzidas em clean replay no SHA exacto;
- schema/ACL/RLS reconciliados com o ambiente de teste;
- contas de teste por papel;
- beneficiário sandbox institucional elegível;
- dados sintéticos e quantidades controladas;
- logs/correlation IDs sem dados sensíveis;
- mecanismo de reset apenas para fixtures isoladas;
- testes de concorrência e retry automatizados.

## 6. Critérios de aprovação

- 100% dos cenários P0 passam.
- Nenhuma operação duplicada em retries/concorrência.
- Nenhuma reserva antes do crédito.
- Nenhum pagamento concluído por comprovativo do comprador.
- Nenhuma allocation antes de crédito reconciliado e stock reservado.
- Nenhuma libertação antes de entrega/recepção e reconciliação.
- Nenhuma fuga RLS/ACL.
- Histórico financeiro e logístico não pode ser apagado por cascade.
- Frontend reflecte o estado persistido depois de reload.
- Todos os resultados estão ligados ao SHA e ambiente exactos.

Falha em qualquer gate P0 bloqueia a certificação E2E.

## 7. Evidência a arquivar

- SHA do código;
- versão e lista de migrations aplicadas no ambiente de teste;
- logs dos workflows CI e clean replay;
- outputs SQL dos testes (sem PII);
- vídeo/capturas de browser por papel;
- IDs sintéticos das operações;
- contagens antes/depois;
- logs de auditoria;
- resultado de concorrência/idempotência;
- aprovação técnica e financeira.

Não arquivar comprovativos reais, números de contas, extractos, documentos pessoais ou tokens em artefactos públicos.

## 8. Estado inicial a 15-12-2026

- PR #131 aberto/Draft, CI e clean replay reportados como sucesso no SHA consultado.
- PR #132 aberto/Draft, três workflows ainda em execução no SHA consultado.
- Nenhuma migration destas branches confirmada como aplicada ao Supabase remoto.
- Checkout central continua bloqueado enquanto não houver destino institucional elegível e reconciliação bancária comprovada.
- Não existe certificação de venda E2E em produção.

## 9. Regra de decisão

A matriz só pode ser marcada como aprovada com evidência reproduzível por cenário. “Compilou”, “PR passou”, “migration existe”, “Preview Ready” ou “o utilizador enviou comprovativo” não são substitutos de teste funcional ou reconciliação bancária.


## Adenda de consolidação — 15-12-2026

Este documento foi incorporado na branch `release/production-consolidation-20261215` como referência operacional. As referências a PRs, SHAs, estados e contagens no corpo principal são snapshots históricos da data indicada; prevalecem os estados actuais registados em `docs/release/PRODUCTION_CONSOLIDATION_SINGLE_RELEASE_2026-12-15.md` e os resultados dos workflows associados ao SHA final. A incorporação documental não executa backup, restore, migration, alteração de dados, nem validação E2E.
