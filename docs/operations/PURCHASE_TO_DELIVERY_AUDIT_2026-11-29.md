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


## Verificações adicionais da segunda passagem

### O preço do frete ainda não está aprovado nas cargas actuais
No snapshot, as 6 cargas têm `currency = 'Kz'`; 4 estão em `pending_buyer_approval` e 2 em `not_offered`; nenhuma tem `driver_quote_status = 'approved'`. A função `get_marketplace_checkout_summary` e a criação da intenção bancária verificam apenas que existe um frete positivo, não que a cotação esteja aprovada pelo comprador. Já a migration proposta de alocações exige `driver_quote_status = 'approved'`. Se for integrada sem alinhar estes gates, uma confirmação bancária real pode falhar ao criar as alocações, revertendo a transacção SQL depois de o banco já ter recebido o dinheiro.

**Acção obrigatória:** o checkout só pode ficar pronto quando a cotação final do motorista estiver aprovada e congelada; o montante apresentado, cobrado, validado e alocado deve vir do mesmo snapshot imutável. Definir também uma política explícita para encomendas sem transporte e para alterações de frete depois de criada a intenção.

### Inconsistência de moeda
As cargas actuais usam `Kz`, enquanto as intenções e alocações propostas usam `AOA`. O código legado de liquidação também usa `Kz` como fallback. Normalizar a moeda ISO `AOA` em todas as operações financeiras e tratar `Kz` apenas como símbolo de apresentação, sem converter nem reescrever históricos sem reconciliação.

### Verificação manual: autorização e expiração
- A função de produção `verify_authorized_recipient_payment` exige `has_role(auth.uid(),'admin')`, enquanto as RPCs de gestão de destinatários usam `has_admin_permission(...,'manage_admins')`. A autorização deve ser uniforme e testada para Admin, root admin e utilizador sem permissão.
- O RPC de submissão do comprovativo tenta marcar uma intenção expirada como `expired` e em seguida lança uma excepção na mesma transacção; o `UPDATE` é revertido com a excepção. O estado expirado deve ser persistido por um caminho que não seja revertido.
- A referência do pagamento tem índices únicos por provedor em `payment_intents` e `payment_attempts`, o que ajuda a impedir reutilização da mesma referência dentro do mesmo provedor. Manter esta garantia e testar referências repetidas/conflitantes.

### Alocações propostas: sem prova de integração em produção
A migration `20261123160000_marketplace_payment_allocations_and_release.sql` e os testes associados estão na branch de reconciliação, não em `main` nem no schema remoto observado. O teste de fixture demonstra a intenção do desenho, mas não substitui a validação contra as funções e constraints reais do projecto. A regra de 8% aplicada ao frete deve ser reconciliada com a política comercial aprovada antes da integração.

### Gate de duas pessoas — falha confirmada no desenho da branch
Na Edge Function da PR #77, o campo `recipient` é fornecido pelo cliente e não é comparado com `auth.getUser().user.email`. O mesmo utilizador autenticado pode, portanto, declarar que está a validar os dois códigos, caso tenha acesso às duas caixas de correio. Além disso, o RPC SQL exige `cf-connecting-ip` em `request.headers`, mas o cliente browser envia apenas `x-client-info` com o token; a presença do cabeçalho IP no PostgREST não foi demonstrada. O gate não deve ser publicado como está.

**Acção obrigatória:** cada código deve ser validado por uma sessão autenticada cuja identidade de email corresponda ao destinatário; os dois aprovadores têm de ter UUIDs de Auth distintos. Emitir grants curtos por utilizador, associados ao desafio aprovado e ao token, e validar o IP apenas no Edge Function onde o cabeçalho é observado pelo servidor. Nunca confiar num IP fornecido pelo browser.

### Moeda, frete e bloqueio de checkout
Enquanto não existir cotação aprovada, o comprador não deve conseguir criar intenção, transferir ou submeter referência. O estado actual de 0/6 cotações aprovadas confirma que ainda não há uma compra elegível para o ciclo completo com transporte segundo as regras actuais.


## Reconciliação do ledger Git — 29-11-2026

Foi confirmada no ledger remoto a presença das oito versões `20261125082808`, `20261125082923`, `20261125083110`, `20261125083317`, `20261125083350`, `20261125083434`, `20261125084057` e `20261125085228`. Estas migrations estavam aplicadas no Supabase, mas ausentes de `main). Os oito ficheiros originais foram repostos nesta branch a partir da branch de implementação `feat/admin-bank-payment-methods`, sem alteração do SQL e sem voltar a executar as migrations no banco.

As migrations posteriores `20261125091000` e `20261125091800` não aparecem no ledger remoto observado; por isso, não foram copiadas nem consideradas aplicadas. A segunda contém o gate de acesso bancário que falha a validação de identidade/IP descrita acima e será substituída por uma versão corrigida, se aprovada em testes isolados.


### Integração mobile: fluxo de pagamentos não é compatível com o web
A revisão da app mobile de origem `TheRuralTeam/mobileagri` encontrou:
- O `PaymentSheet` chama a Edge Function `create-order-payment`, que não existe em `main` nem na branch de integração importada.
- A app envia o provider ID `multicaixa_reference`; o banco remoto só contém `multicaixa_express` e `unitel_money` (ambos desactivados), além de `agrilink_authorized_recipient`.
- O mobile inicia um fluxo de `orders` directamente; o checkout web trabalha com `pre_orders`, destinatário bancário AgriLink e intenção de pagamento dedicada. Não há ainda um contrato comum.
- A função `previewPayment` simula sucesso após alguns segundos, mas o único botão que a chama está dentro de `{__DEV__ ? ...}`; a simulação está limitada ao build de desenvolvimento no componente revisto. Não deve ser portada para qualquer caminho de produção.

**Acção:** antes de activar pagamentos na app, substituir o fluxo mobile por um cliente do mesmo contrato de checkout e pagamento do web (pré-compra, freight quote aprovado, payment intent, prova/estado, webhook/admin review). Remover ou isolar o endpoint inexistente e alinhar IDs de provider. A app só pode ser considerada integrada depois de build e teste Android físico.


## Terceira passagem — bloqueios financeiros e de autorização confirmados directamente na produção

Consulta read-only adicional em 29-11-2026 ao projecto oqcrfqtlfqwrxxmsjpaf confirmou os seguintes factos. Nenhum dado, schema, policy, função, segredo ou deployment foi alterado.

### Estado real do destino e dos provedores
- payment_authorized_recipients contém um destinatário; está active=false, verified_at IS NULL e não arquivado.
- payment_providers contém unitel_money, multicaixa_express e agrilink_authorized_recipient. Os três estão enabled=false. Os dois provedores externos permanecem em test_mode=true; o destinatário autorizado está test_mode=false mas inactivo.
- payment_intents, payment_attempts e payment_allocations têm zero registos no momento da consulta. Não existe evidência operacional de um pagamento recebido ou alocado.
- A função de checkout devolve payment_ready=false no estado actual porque não há provedor activo nem destinatário verificado/activo. Esta protecção actual não resolve o defeito de gate descrito abaixo.

### Defeitos de autorização e integridade financeira
1. verify_authorized_recipient_payment(uuid) verifica has_role(auth.uid(),'admin'), enquanto as RPCs de gestão do destinatário usam has_admin_permission(...,'manage_admins'). A enumeração admin_permission não tem uma permissão específica manage_payments. A confirmação manual precisa de autorização explícita e consistente, com root admin e Admin comum testados separadamente.
2. create_authorized_recipient_payment_intent aceita uma cotação positiva, mas não exige driver_quote_status='approved' nem valida inequivocamente que o preço cobrado é a cotação final aprovada. O resumo de checkout também não exige esse estado. O trigger de alocação proposto na migration 20261123160000 exige a cotação aprovada ao mudar a intenção para succeeded. Uma confirmação bancária legítima pode assim falhar dentro da transacção SQL e deixar o banco com fundos recebidos mas a intenção sem sucesso. Corrigir o gate antes de aceitar qualquer pagamento.
3. A função de criação da intenção guarda snapshot do destinatário, mas não congela um snapshot financeiro completo e imutável de produto, frete, fornecedor, motorista, moeda e política de comissão. Alterações posteriores ao preço/associação podem quebrar a reconciliação.
4. submit_authorized_recipient_payment_proof tenta actualizar para expired e depois lança uma excepção na mesma transacção. O UPDATE é revertido. A expiração tem de ser persistida por um caminho que conclua sem lançar uma excepção depois da alteração, e coberta por teste.
5. A confirmação manual actual marca intenção e pré-compra como pagas após a chamada do Admin, mas não exige evidência bancária estruturada (referência externa, valor creditado, moeda, conta beneficiária e data de crédito) nem uma separação explícita entre quem submeteu e quem aprovou.
6. A tabela payment_allocations em produção tem recipient_user_id NOT NULL. A migration proposta na PR altera esta regra para permitir a parcela platform_fee sem utilizador. Esta divergência tem de ser testada numa base isolada que reproduza o schema remoto, não apenas num fixture simplificado.
7. A migration proposta cria marketplace_payouts e marketplace_payout_beneficiaries apenas na branch; ambas as tabelas ainda não existem em produção. Não há fluxo de transferência nem confirmação de crédito ao fornecedor/motorista provado.
8. A proposta fixa uma comissão de 8% sobre o frete. A política comercial ainda não foi confirmada como regra aprovada para este produto; não a tratar como verdade nem a activar até decisão formal. O valor total deve reconciliar: produto + frete = fornecedor + motorista + comissão/taxas aprovadas.
9. A policy Authenticated can view freight loads continua com USING (true). As policies permissivas são combinadas por OR; adicionar uma policy restritiva não neutraliza esta policy ampla. A policy tem de ser removida/substituída numa migration testada com matriz de perfis.

### Sequência técnica obrigatória — finanças primeiro
- [ ] Definir e implementar permissão explícita para rever/confirmar pagamentos; impedir auto-aprovação do próprio comprovativo e registar actor, timestamp e evidência.
- [ ] Tornar a verificação manual um processo de reconciliação: confirmar crédito no extracto/portal bancário, referência, montante exacto, moeda AOA, destinatário e estado; comprovativo do comprador continua não confiável até verificação independente.
- [ ] Exigir cotação de motorista aprovada e congelar snapshot imutável antes de criar intenção; rejeitar qualquer alteração de preço/beneficiário após a intenção.
- [ ] Corrigir persistência da expiração e testar referências duplicadas, divergência de valor/moeda, eventos repetidos e concorrência.
- [ ] Definir política de comissão/taxas aprovada antes de criar alocações; provar soma exacta e idempotência.
- [ ] Implementar ledger de alocações e payout com estados distintos: blocked → available → processing → paid; só marcar paid quando existir referência de transferência e confirmação externa do crédito ao beneficiário.
- [ ] Implementar gate de duas identidades distintas para operações sensíveis do destinatário; cada aprovação deve estar ligada à sessão autenticada real, não a um email declarado pelo browser.
- [ ] Corrigir RLS de cargas removendo a policy USING (true) e testar acesso negativo por perfil.
- [ ] Identificar banco/provedor, obter contrato/API e sandbox, e só então construir adaptador automático. Não inventar endpoints, credenciais, assinatura ou comportamento do provedor.
- [ ] Reproduzir o schema remoto em branch/ambiente descartável, executar migrations e pgTAP, testar todas as RPCs e simular falhas/retentativas sem dinheiro real.
- [ ] Executar E2E com banco/provedor em sandbox. A prova de crédito real controlado só ocorre depois, com conta AgriLink verificada, autorização explícita e reconciliação.

### Bloqueios externos que exigem decisão/credenciais fora do código
- Banco/provedor que receberá os fundos e disponibilizará API, webhooks, consulta de estado e ambiente sandbox.
- Verificação independente da titularidade da conta oficial AgriLink e autorização formal para activá-la.
- Política comercial aprovada de comissão, taxas, reembolsos, cancelamentos, disputas e momento de libertação.
- Beneficiários e meios de pagamento de fornecedor/motorista, incluindo processo de verificação da titularidade.

**Conclusão desta passagem:** o checkout continua bloqueado correctamente no estado observado, mas o backend não está pronto para ser activado. O próximo trabalho de código deve fechar autorização, cotação aprovada, snapshot financeiro, expiração, ledger e payout antes de qualquer configuração real de provedor.


## Decisão adicional — configuração dinâmica de bancos e métodos no Admin (29-11-2026)

O utilizador aprovou que a AgriLink possa configurar futuramente novos bancos e opções de pagamento directamente no painel Admin. A implementação não pode depender de uma lista fixa no frontend nem de deploy para cada novo banco/conta.

### Modelo de domínio recomendado

Separar entidades e responsabilidades, sem confundir o banco que recebe fundos com o canal que o comprador utiliza:

1. **Instituições (financial institutions):** bancos, carteiras móveis e instituições autorizadas. Campos conceptuais: identificador estável, nome, tipo, país, estado e metadados públicos.
2. **Métodos (payment methods):** transferência bancária, depósito, carteira móvel e métodos futuros. Campos: código estável, rótulo, tipo, instruções, modo manual/automático, moedas, limites, disponibilidade e ordenação.
3. **Contas beneficiárias (recipient accounts):** várias contas por instituição, titular, identificador, moeda, instruções, conta principal/alternativa, limites, estado de verificação, estado operacional e datas de validade.
4. **Associações método-destino:** relacionam métodos e contas elegíveis; permitem, por exemplo, que uma transferência bancária mostre BIC, BFA e BAI sem transformar cada banco num adaptador de pagamento diferente.
5. **Adaptadores de provedor:** catálogo allow-listed no código para integrações automáticas concretas. O Admin pode activar/configurar adaptadores suportados, mas não fornecer URLs ou código arbitrário executável.
6. **Snapshots por intenção:** copiar para a intenção os dados exactos apresentados no checkout, valor, moeda, método, instituição, beneficiário e referência. A edição posterior do catálogo não pode alterar uma operação existente.
7. **Auditoria e segregação:** trilho append-only com actor, acção, timestamp e alterações relevantes. Separar quem edita, quem verifica titularidade e quem activa; para operações críticas, exigir duas identidades Auth distintas.

### Segurança e comportamento obrigatório

- O browser nunca escolhe livremente um beneficiário nem envia identificadores bancários para definir o destino final. O backend resolve a configuração activa e verificada.
- RLS deve negar acesso directo a tabelas privadas de configuração. O comprador recebe apenas os campos estritamente necessários por RPC segura e apenas para métodos elegíveis.
- Alterar instituição, titular, número de conta, moeda ou dados de destino suspende a conta e limpa a verificação anterior; nova validação é obrigatória.
- Desactivar ou arquivar bloqueia novas intenções, mas não apaga nem altera snapshots e histórico financeiro já criados.
- Nunca guardar segredos de API, tokens, passwords ou chaves em colunas acessíveis ao frontend. Usar secrets de Edge Functions/secret manager e nunca devolver segredos ao cliente.
- A criação dinâmica de um método manual pode ser feita por configuração. Um novo método automático exige adaptador de integração, contrato técnico, sandbox, revisão de segurança e testes; não pode ser activado apenas por inserir um registo na base de dados.
- A confirmação manual exige evidência de crédito independente e estruturada. Upload de comprovativo é apenas submissão do comprador.
- A configuração do catálogo não autoriza a AgriLink a custodiar ou movimentar fundos sem validação jurídica, contratual e bancária apropriada.

### Configuração inicial registada (não activa)

- **BIC:** conta bancária principal oficial declarada pelo utilizador. Dados completos, prova de titularidade e autorização operacional ainda pendentes.
- **BFA e BAI:** contas alternativas beneficiárias da AgriLink; os identificadores foram fornecidos pelo utilizador, mas não foram copiados para esta documentação e continuam por validar.
- **Unitel Money:** método previsto para a primeira fase; integração e mecanismo de confirmação ainda não comprovados.
- O catálogo deverá permitir acrescentar qualquer instituição/método futuro suportado sem reescrever o checkout.

### Lacuna face ao schema existente

A tabela actual payment_authorized_recipients tem um campo channel limitado por CHECK a um conjunto fixo de valores e combina informação de canal com conta beneficiária. As RPCs existentes de administração permitem gerir destinatários, mas não demonstram um catálogo genérico de instituições, métodos, associações e adaptadores. Portanto, não basta adicionar mais valores ao CHECK ou criar mais linhas nessa tabela.

Antes de criar migrations:
- [ ] inspeccionar todos os consumidores web/mobile, RPCs, triggers, views e tipos gerados que leem payment_authorized_recipients;
- [ ] desenhar migração compatível, sem quebrar intents existentes, referências, snapshots ou reconciliação;
- [ ] criar catálogo normalizado e uma camada de compatibilidade temporária para dados históricos;
- [ ] substituir permissões genéricas por permissões financeiras explícitas e testar root admin/Admin comum;
- [ ] criar testes de RLS/pgTAP para isolamento, alterações sensíveis, concorrência e snapshots;
- [ ] validar o schema remoto numa base isolada antes de gerar migration final e só depois pedir autorização separada para qualquer aplicação em produção.

**Estado:** decisão e especificação registadas na branch de integração. Não foram criadas migrations novas, não foi alterado código do frontend, não foram feitas alterações Supabase e nenhum método/beneficiário foi activado. A implementação permanece pendente de desenho compatível e testes.



## Auditoria adicional de produção — 01-12-2026

Esta passagem foi read-only. Nenhum dado de comprador, fornecedor, motorista, pagamento ou beneficiário foi alterado.

### Estado operacional observado

- `pre_orders`: 11 aceites e não pagos, 3 pendentes e 1 rejeitada.
- `freight_loads`: 10 cargas, todas ligadas a pré-encomendas; 7 com `driver_quote_status=pending_buyer_approval` e 3 com `not_offered`.
- `payment_intents`: sem intenções operacionais; `payment_attempts`: sem tentativas operacionais.
- `freight_settlements`: sem liquidações; `freight_load_events`: sem eventos registados.
- Provedores activos em modo live: zero. Destinatários bancários activos e verificados: zero.
- A única conta de transferência consultada está inactiva e sem `verified_at`. Os providers `unitel_money` e `multicaixa_express` estão desactivados e em modo de teste.

### Falhas adicionais confirmadas

1. **A consulta de propostas do comprador está incompatível com a base de dados.** `src/pages/Profile.tsx` selecciona `buyer_quote_approved` e `supplier_quote_approved` em `freight_loads`, mas ambas as colunas não existem no schema de produção. A consulta falha e a interface não consegue carregar as propostas. A migration `20261124180000_three_party_freight_negotiation.sql` que adiciona essas colunas está no Git, mas não consta do histórico de migrations aplicado em produção.
2. **O RPC de aprovação não persiste os indicadores esperados pela interface.** A função de produção `respond_to_freight_quote` altera `driver_quote_status`, mas não actualiza os dois indicadores acima. A migration posterior que define o modelo de aprovação do comprador e fornecedor também não foi aplicada.
3. **O checkout não exige acordo de transporte.** `get_marketplace_checkout_summary`, `create_authorized_recipient_payment_intent`, `get_marketplace_payment_recipients` e `verify_authorized_recipient_payment` não garantem todos, no backend, que a proposta do motorista foi aprovada pelo comprador antes de criar/confirmar a cobrança. A criação de intenção pode usar `offered_price` antes de `driver_offered_price`, em vez de congelar o preço efectivamente proposto pelo motorista.
4. **A expiração da transferência manual não é persistida.** `submit_authorized_recipient_payment_proof` actualiza a intenção para `expired` e lança uma excepção na mesma transacção; a excepção reverte a actualização.
5. **O pagamento automático não sincroniza o estado da pré-encomenda.** O trigger actual `sync_order_payment_status` actualiza apenas `orders` quando `order_id` existe. Não foi encontrado trigger equivalente para actualizar `pre_orders.payment_status` quando uma intenção `order_payment` fica `succeeded`; a confirmação de transferência manual faz essa actualização directamente, mas o caminho automático não demonstra a mesma sincronização.
6. **RLS e QR das cargas.** A policy `Authenticated can view freight loads` continua com `USING (true)`; a coluna `qr_token` continua na tabela pública `freight_loads`. A view `products_public` está com comportamento `SECURITY DEFINER`, e o advisor do Supabase assinala-a como risco de contorno de RLS.
7. **Mobile e web não partilham o mesmo fluxo de compra.** O app `mobileagri` aponta para o mesmo Supabase, mas o seu checkout chama `create-order-payment`, usa o provider ID `multicaixa_reference` (inexistente em `payment_providers`) e cria registos em `orders`, não em `pre_orders`. A Edge Function está activa em produção, mas não está versionada no repositório AgriLink; o seu código define `TRANSPORT_FEE_KZ = 0` e contém um TODO para calcular o transporte. Não há registos `orders` nem cargas ligadas a `order_id` em produção. A função `payment-webhook` e o checkout principal têm registry sem adaptadores registados; logo, não há integração automática real activa.
8. **A liquidação tem modelos concorrentes por resolver.** A migration de alocações propõe 92% do frete para o motorista e 8% para a AgriLink; a migration `20261124190000_supplier_driver_commissions.sql` propõe 10% sobre o frete para o motorista e 8% sobre o produto para o fornecedor. Não integrar os dois ledgers nem activar pagamentos de saída antes de aprovar uma única política comercial.

### Segurança e migrations

- A policy ampla de leitura de cargas e a coluna pública de QR foram também identificadas na PR #68, mas a PR permanece aberta e não mergeable; não foi aplicada.
- As migrations `20261124180000` e `20261124190000` existem no Git principal, mas não constam do histórico remoto de migrations. Não devem ser aplicadas cegamente: a primeira contém uma assinatura antiga de `submit_freight_quote` e uma definição de retorno de `respond_to_freight_quote` que precisa de ser reconciliada com as funções actuais.
- A migration de entrega com evidência e o ledger de alocações da branch `feat/complete-purchase-delivery-lifecycle` continuam por aplicar em produção.
- A PR #92 de notificações passou CI; continua separada e não foi integrada em `main`.

### Próximas correcções técnicas

- [ ] Reconciliar o histórico de migrations sem executar versões antigas que substituam RPCs actuais.
- [ ] Restaurar os campos de aprovação do frete e tornar a aprovação do comprador explícita e persistente.
- [ ] Bloquear a criação de qualquer intenção de pagamento até o preço do motorista estar aprovado; congelar o snapshot do produto, frete, moeda e beneficiário.
- [ ] Corrigir a expiração e sincronizar `payment_intents` com `pre_orders.payment_status` de forma idempotente.
- [ ] Fechar RLS de `freight_loads`, remover o QR da tabela pública e alterar `products_public` para invoker, mantendo as consultas legítimas.
- [ ] Unificar o checkout mobile com o fluxo `pre_orders`/frete da web; retirar o caminho legado que calcula transporte zero.
- [ ] Integrar evidência de recolha/entrega e confirmação do comprador antes de qualquer liquidação.
- [ ] Resolver a política de comissões e verificar o destinatário bancário/provedor antes de activar qualquer pagamento.

**Conclusão:** o ciclo continua incompleto e o checkout deve permanecer bloqueado. Esta auditoria encontrou também uma falha que impede a própria interface do comprador de carregar as propostas de frete. Nenhuma cobrança ou liquidação foi simulada, e nenhuma alteração foi aplicada à produção nesta passagem.
