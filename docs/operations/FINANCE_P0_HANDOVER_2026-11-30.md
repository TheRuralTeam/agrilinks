# Handover P0 — catálogo financeiro, reconciliação e ciclo de pagamento AgriLink

**Data de referência:** 30-11-2026  
**Repositório:** `TheRuralTeam/agrilinks`  
**Branch de trabalho:** `feat/admin-bank-catalogue-agrilink-accounts`  
**Último HEAD conhecido no início desta passagem:** `d657fdc fix(finance): require active institution for beneficiary accounts`  
**Estado:** em desenvolvimento; não aprovado para produção.

> Este documento é o ponto de retoma. Distingue factos verificados, implementação existente, riscos, trabalho pendente e sequência recomendada. Se o estado da branch tiver mudado depois da data acima, confirmar primeiro `git status`, `git log` e `git rev-parse HEAD`.

## 1. Objectivo de negócio

Implementar um fluxo financeiro centralizado, auditável e seguro, no qual **o comprador paga à AgriLink** e não a um beneficiário P2P externo. O dinheiro recebido deve ser conciliado com a pré-compra, produto, frete e obrigações de cada interveniente; permanece retido até à conclusão comprovada da entrega. Só depois são autorizados os pagamentos manuais ao fornecedor e ao motorista, cada um com evidência bancária própria.

### Resultado final esperado

1. O comprador aceita uma pré-compra e vê apenas métodos e contas oficiais AgriLink activos, verificados e elegíveis.
2. O backend cria uma intenção de pagamento com referência única e imutável, associada à pré-compra, conta seleccionada, valor, moeda e snapshot das instruções.
3. O comprador efectua a transferência e pode submeter referência/comprovativo como informação auxiliar. Isso **não** marca o pagamento como recebido.
4. Um utilizador com permissão financeira `manage_payments` consulta a conta/extracto bancário fora da aplicação, confirma o crédito efectivo e regista conta, referência bancária, montante, moeda, actor e instante da reconciliação.
5. O backend valida que o crédito corresponde à intenção, valor, moeda, conta e referência, impede duplicação e regista auditoria.
6. A confirmação financeira gera alocações consistentes para fornecedor, motorista e comissão/taxas aprovadas. Não se pode inventar ou assumir a taxa comercial.
7. Os montantes ficam bloqueados até todos os gates de entrega estarem satisfeitos: recolha/handover, prova de transporte/entrega, estado entregue e confirmação de recepção do comprador.
8. Cada pagamento de saída ao fornecedor/motorista é registado separadamente, com beneficiário verificado, montante, moeda, referência da transferência, actor, timestamp e evidência privada. Um ficheiro carregado, por si só, não prova uma transferência.
9. Toda a operação é rastreável por referência e auditável, sem expor dados privados a perfis não autorizados.

## 2. Regras que não podem ser alteradas sem decisão explícita

- Os fundos de produto e transporte entram primeiro numa conta AgriLink.
- BFA, BAI e Unitel Money são os métodos inicialmente pretendidos. BIC deve poder existir no catálogo genérico, mas não deve ser anunciado como método activo sem conta/destino validado. Unitel Money é carteira móvel, não banco.
- Não anunciar Afrimoney, PayPay ou Multicaixa Express como canais de pagamento AgriLink sem suporte operacional e destino oficial validado.
- Referência ou comprovativo do comprador não confirma crédito.
- Nenhuma RPC chamada pelo browser pode aceitar do cliente a decisão de que o dinheiro foi recebido.
- A confirmação financeira é restrita a `manage_payments`; Root Admin segue a regra de autorização do backend. Administrador genérico não recebe acesso financeiro automaticamente.
- Criador e verificador/activador de conta beneficiária têm de ser identidades distintas.
- A alteração de identificador bancário/titular/instituição invalida a verificação anterior e suspende a conta até nova verificação.
- Arquivar/desactivar uma conta impede novas operações, mas não altera snapshots nem histórico de intenções existentes.
- A libertação de alocações depende da confirmação do comprador e das evidências de entrega exigidas pelo fluxo; nunca apenas do estado de pagamento.
- Não afirmar que existe transferência bancária automática. Sem adaptador e integração real com PSP/banco, a operação é manual e reconciliada por uma pessoa autorizada.
- Não guardar PINs, passwords, tokens ou segredos em tabelas acessíveis pelo frontend, README, logs ou chat.
- Não aplicar migrations, activar contas, fazer operações reais, integrar em `main` ou publicar sem autorização explícita.

## 3. Onde parámos — estado factual em 30-11-2026

### 3.1 Git e implementação nesta branch

- Branch: `feat/admin-bank-catalogue-agrilink-accounts`.
- Último HEAD conhecido: `d657fdc`; confirmar antes de continuar.
- A branch contém uma primeira implementação do catálogo de instituições e gestão administrativa de destinatários.
- Migration proposta: `supabase/migrations/20261130010000_secure_payment_admin_and_institutions.sql`.
- Catálogo inicial sem activação operacional confirmada: BIC, BFA, BAI e Unitel Money (tipo `mobile_money`).
- Rota administrativa: `/admindashboard/contas-agrilink`, protegida por `manage_payments` no frontend.
- A migration cria RPCs administrativas para instituições e destinatários, com validação de permissão no servidor e separação de funções na verificação/activação.
- A migration **não foi aplicada à produção**. Não existe confirmação de teste numa base isolada, build, lint, TypeScript, testes SQL ou Supabase Advisors aprovados.
- A rota/UI não constitui prova de que o ciclo financeiro está completo.

### 3.2 Autorização

- A enumeração `public.admin_permission` recebeu `manage_payments` através da migration `20261129231651_add_manage_payments_permission.sql`.
- `public.has_admin_permission(user, permission)` aceita Root Admin ou uma permissão explícita em `admin_permissions`.
- `public.assert_payment_admin()` existe na migration da branch e deve ser reutilizada nas RPCs de escrita financeira.
- O `AuthContext` expõe `hasPermission`; a página P2P ainda usa `isAdmin || isRootAdmin` para controlar a revisão de aplicações e a fila financeira. Esta separação de permissões está pendente.
- Não presumir que `isSuperRoot` no frontend equivale a autorização no banco: confirmar e alinhar a regra do servidor.

### 3.3 Produção Supabase — factos verificados por consultas read-only

Project ref: `oqcrfqtlfqwrxxmsjpaf` (região São Paulo).

Foram confirmadas as tabelas legadas `p2p_orders`, `p2p_beneficiaries`, `p2p_beneficiary_accounts`, `p2p_matches`, `payment_intents`, `payment_attempts`, `payment_authorized_recipients` e `payment_allocations`.

- A tabela de produção `payment_authorized_recipients` é um catálogo legado de destinatários; não foi encontrada a tabela `payment_institutions`.
- A tabela de produção `payment_allocations` é legada e tem `recipient_user_id NOT NULL`, `wallet_transaction_id` e `released_at`. Não é a mesma coisa que as tabelas `marketplace_payment_allocations` ou `marketplace_payouts) da proposta de branch.
- Não foram encontradas em produção as tabelas propostas `marketplace_payment_allocations`, `marketplace_payouts`, `marketplace_payout_audit` ou `marketplace_payout_beneficiaries`.
- Não foram encontradas em produção as RPCs `assert_payment_admin`, `admin_reconcile_marketplace_payment` ou `admin_transition_marketplace_payout`.
- As migrations históricas de destinatários bancários já aplicadas foram registadas no Git; não as reexecutar só para as voltar a documentar.
- O destinatário bancário existente foi reportado inactivo e não verificado; providers estavam desactivados e não havia intents, attempts ou allocations na verificação anterior. Reconfirmar antes de qualquer alteração operacional.

### 3.4 Bloqueios críticos encontrados em funções de produção

**A. `admin_complete_p2p_order(uuid,text)`**

- Está exposta a `authenticated` e verifica papel admin genérico.
- Quando a ordem está `under_review` e a intenção `processing`, altera a intenção para `succeeded`, marca a pré-compra como paga e conclui a ordem.
- Não exige confirmação independente do crédito no extracto bancário, nem referência de transacção bancária, conta reconciliada ou evidência de crédito.
- Portanto, não pode ser usada como mecanismo de reconciliação financeira.

**B. `verify_authorized_recipient_payment(uuid)`**

- Está exposta a `authenticated` e verifica papel admin genérico.
- Verifica estado/referência/valor da intenção e pré-compra, mas não confirma crédito efectivo no banco.
- Também não pode ser considerada confirmação financeira segura.

**C. `create_p2p_order(uuid,text)`**

- Cria uma ordem P2P com beneficiários externos e intenção `purpose='p2p_payment'`.
- A UI antiga oferece canais Unitel Money, Multicaixa Express, transferência bancária, Afrimoney e PayPay.
- Este fluxo não é equivalente ao checkout central AgriLink. Não o substituir com simples renomeação de canais nem o desligar antes de identificar todas as dependências e definir a migração funcional.

**D. `apply_wallet_payment_webhook(...)`**

- O ACL de produção restringe a execução directa a `service_role`, o que é positivo.
- O corpo trata qualquer `purpose` diferente de `order_payment` como depósito de carteira. Assim, `p2p_payment` pode cair indevidamente no ramo de depósito de carteira.
- Corrigir para uma allow-list explícita dos propósitos suportados e rejeitar propósitos não suportados antes de qualquer escrita financeira.
- O endpoint de webhook usa uma registry de adaptadores, mas a lista `adapters` está vazia. Não existe adaptador PSP registado; não afirmar que webhooks ou pagamentos automáticos estão operacionais.

### 3.5 Checkout, ledger e entrega

- O serviço frontend tem `createAuthorizedRecipientPaymentIntent`; foi observado que usa `crypto.randomUUID()` por chamada, apesar de existir helper `getMarketplacePaymentIdempotencyKey(preOrderId, providerId)`. A idempotência está por corrigir.
- O checkout e a criação de intenção não estavam a exigir, de forma consistente, uma cotação de motorista aprovada antes de congelar o montante.
- A migration de alocações proposta escuta intents `succeeded` com `purpose='order_payment'`; o fluxo P2P usa `p2p_payment` e não entra nesse trigger.
- A migration de alocações da branch precisa de ser comparada com o esquema real da tabela `payment_allocations` em produção antes de qualquer deployment. Não criar uma segunda contabilidade sem plano de compatibilidade.
- A regra de libertação de fundos proposta exige pré-compra paga, carga entregue, driver associado, timestamps de recolha/handover/entrega, evidência de entrega e confirmação de recepção do comprador. Preservar este gate.
- A comissão de 8% aparece numa implementação proposta, mas não está aprovada comercialmente. Não a aplicar como regra definitiva sem decisão formal.

## 4. Riscos e defeitos ainda por resolver na implementação da branch

1. `admin_update_payment_institution` pode permitir alterações de código/nome/tipo de instituição quando existem contas associadas. Bloquear a alteração ou actualizar e validar atomicamente todas as referências.
2. A validação de canais aceita opções antigas (`multicaixa_express`, `afrimoney`, `paypay`) e não garante correspondência entre tipo de instituição e canal. Alinhar catálogo, checkout e validação server-side.
3. `p_channel NOT IN (...)` não rejeita `NULL`; acrescentar validação explícita.
4. A consulta pública de destinatários precisa excluir instituições inactivas/arquivadas e devolver a identidade da instituição necessária para o snapshot.
5. O ecrã de auditoria filtra `PAYMENT_RECIPIENT_%` e pode omitir eventos de criação/alteração/arquivo de instituições.
6. Beneficiários legados com `created_by IS NULL` não podem cumprir a regra de segregação de funções; documentar procedimento de migração/revalidação sem atribuir criadores fictícios.
7. A chave de idempotência da intenção deve ser estável por pré-compra e conta/método seleccionado; chamadas repetidas não podem criar intenções duplicadas.
8. A página P2P usa a mesma flag `canReview` para aplicações de beneficiários e validação financeira. Separar permissões e acções.
9. A fixture SQL actual não simula `admin_permission`, `has_admin_permission` ou `assert_payment_admin`; os testes existentes usam um booleano genérico `test.is_admin`.
10. A suite de alocações testa mudança directa de estado para `succeeded`; precisa testar a RPC de reconciliação e a rejeição de confirmação sem crédito bancário verificado.

## 5. Plano de execução — ordem obrigatória

### Fase 0 — Fixar baseline e preservar dados

- [ ] Confirmar branch, working tree, HEAD, upstream e commits recentes.
- [ ] Confirmar que nenhuma alteração local do Codespace se perde.
- [ ] Rever migrations já aplicadas em produção e o ledger Supabase; não duplicar nem reexecutar migrations antigas.
- [ ] Manter todo o trabalho nesta branch até revisão e QA.
- [ ] Não aplicar alterações em produção nesta fase.

**Comandos de baseline:**

```bash
cd /workspaces/agrilinks || exit 1
git status --short --branch
git rev-parse HEAD
git log -8 --oneline --decorate
git branch --show-current
git diff --stat
```

### Fase 1 — Separar checkout AgriLink do P2P legado

- [ ] Mapear todas as páginas, serviços, RPCs e triggers que chamam `create_p2p_order`, `admin_complete_p2p_order` e `verify_authorized_recipient_payment`.
- [ ] Identificar o checkout central actualmente ligado a `createAuthorizedRecipientPaymentIntent`.
- [ ] Definir o fluxo oficial para o comprador pagar à conta AgriLink seleccionada.
- [ ] Manter P2P externo apenas se existir caso de uso independente claramente separado; não apresentar beneficiários P2P como destinatários AgriLink.
- [ ] Só depois substituir o botão antigo de “Validar e concluir” por um ecrã de reconciliação bancária.

**Critério de saída:** o caminho do comprador cria intenção para uma conta oficial AgriLink e não cria ordem dirigida a beneficiário P2P externo.

### Fase 2 — Fechar autorização e reconciliação de entrada

- [ ] Criar/ajustar RPC transaccional de reconciliação, protegida por `assert_payment_admin()`.
- [ ] Exigir intenção pendente, pré-compra válida, valor/moeda exactos, conta AgriLink seleccionada e activa no snapshot, referência bancária e actor autenticado.
- [ ] Impedir que o mesmo movimento bancário/referência seja aplicado a duas intenções.
- [ ] Registar actor, instante, conta, instituição, referência bancária, montante, moeda e evidência privada opcional.
- [ ] Tornar a operação idempotente e protegida por lock/concurrency control.
- [ ] Não aceitar a referência do comprador como prova de crédito.
- [ ] Revogar execução de `verify_authorized_recipient_payment` e `admin_complete_p2p_order` por `authenticated`; preservar assinaturas se houver dependências e substituir comportamento por rejeição explícita ou fluxo seguro compatível.
- [ ] Retirar chamadas de frontend às RPCs legadas depois de a substituição estar ligada.
- [ ] Corrigir `apply_wallet_payment_webhook` com allow-list explícita de propósitos, preservando a execução apenas por `service_role`.

**Critério de saída:** nenhum utilizador autenticado ou administrador genérico consegue marcar um pagamento como recebido sem reconciliação independente autorizada.

### Fase 3 — Alinhar o catálogo e checkout

- [ ] Corrigir incompatibilidade de instituição/canal e rejeitar canais não suportados.
- [ ] Garantir que só instituições e contas activas, verificadas e dentro dos limites aparecem no checkout.
- [ ] Congelar snapshot de instituição, conta, titular, instruções, método, valor, moeda e referência na intenção.
- [ ] Corrigir a chave de idempotência.
- [ ] Alterações de dados bancários invalidam verificação e suspendem a conta.
- [ ] A consulta de checkout não pode depender de dados enviados livremente pelo browser.
- [ ] Incluir eventos de instituição no histórico de auditoria.
- [ ] Tratar registos legados sem `created_by` por processo auditável, sem inventar autoria.

**Critério de saída:** catálogo dinâmico sem deploy, elegibilidade server-side e snapshot estável por operação.

### Fase 4 — Ledger, alocações e payouts

- [ ] Comparar integralmente o esquema de produção `payment_allocations` com o DDL proposto; decidir migração compatível ou nova tabela com nome distinto.
- [ ] Definir formalmente produto, frete, comissão e montantes de cada interveniente; obter aprovação comercial da taxa.
- [ ] Criar alocações idempotentes apenas depois de reconciliação de entrada válida.
- [ ] Impedir alocação acima do montante recebido e exigir soma exacta com moeda consistente.
- [ ] Preservar fundos bloqueados até todos os gates de entrega.
- [ ] Definir beneficiários de payout verificados para fornecedor e motorista.
- [ ] Registar transferência de saída real separadamente por beneficiário, montante, conta, referência, actor, instante e prova privada.
- [ ] Só marcar payout como `paid` após confirmação efectiva da transferência; a mera existência de `proof_url` não basta.
- [ ] Auditoria append-only para cada transição financeira.

**Critério de saída:** ledger reconcilia exactamente cada kwanza recebido e cada obrigação, sem libertação antecipada nem payout sem evidência de transferência.

### Fase 5 — Ciclo operacional e entrega

- [ ] Confirmar pedido recebido pelo fornecedor e decisão aceitar/rejeitar.
- [ ] Confirmar motorista, veículo, recolha e handover do fornecedor.
- [ ] Associar tracking à entrega e controlar permissões por comprador/motorista/Admin.
- [ ] Preservar última localização com timestamp e estado “sem actualização” quando offline; sincronizar fila idempotente quando a rede regressar.
- [ ] Exigir prova de entrega e confirmação do comprador.
- [ ] Libertar alocações apenas depois dos gates definidos.
- [ ] Notificar comprador, fornecedor e motorista sobre estados relevantes.
- [ ] Não confundir “entregue” com “payout transferido”.

**Critério de saída:** teste E2E desde pré-compra até recepção, com prova e estados consistentes para os três perfis.

### Fase 6 — Testes e validação independente

- [ ] Corrigir fixtures para testar `manage_payments`, Root Admin, admin genérico, utilizador comum e service role.
- [ ] Testar reconciliação correcta, valor errado, moeda errada, conta errada, referência duplicada, intenção expirada, intenção já reconciliada e concorrência.
- [ ] Testar webhook com propósito permitido, `p2p_payment` não suportado, payload inválido, assinatura inválida, evento duplicado e montante divergente.
- [ ] Testar catálogo: criação, edição, verificação por outro actor, activação, suspensão, arquivo e alteração de dados bancários.
- [ ] Testar RLS de comprador, fornecedor, motorista, admin sem `manage_payments` e admin financeiro.
- [ ] Testar libertação antes/depois da recepção e com cada evidência em falta.
- [ ] Executar testes SQL numa base descartável, lint, TypeScript, build e CI.
- [ ] Fazer revisão de segurança das migrations, RPCs SECURITY DEFINER, grants, search_path, RLS, Storage e logs.
- [ ] Validar Preview e fluxos por perfil antes de qualquer pedido de produção.

### Fase 7 — Deploy controlado

- [ ] Preparar plano de migrations com ordem, pré-condições, impacto e rollback.
- [ ] Fazer backup/confirmar recuperação e rever locks/tempo de execução.
- [ ] Obter autorização explícita antes de aplicar migrations no projecto de produção.
- [ ] Obter autorização da equipa proprietária da Vercel para deploy.
- [ ] Aplicar migrations aprovadas uma vez, verificar ledger e dados.
- [ ] Publicar commit aprovado e validar domínio Production.
- [ ] Fazer teste controlado de crédito real apenas com autorização e montante acordados.
- [ ] Registar commit SHA, migration IDs, deployment, evidências e resultado final.

## 6. Matriz de testes mínimos

| Cenário | Resultado esperado |
|---|---|
| Comprador submete comprovativo sem crédito confirmado | Intenção continua pendente; não cria alocações |
| Admin genérico tenta reconciliar | RPC rejeita por falta de `manage_payments` |
| Utilizador sem sessão tenta reconciliar | RPC rejeita |
| Admin financeiro confirma crédito exacto na conta seleccionada | Uma reconciliação auditada é registada |
| Referência bancária já usada | Segunda reconciliação rejeitada |
| Valor/moeda/conta não correspondem | Reconciliação rejeitada sem efeitos parciais |
| Repetição da mesma chamada | Mesmo resultado; sem duplicação |
| Conta suspensa depois da criação da intenção | Snapshot histórico permanece; novas intenções não usam a conta |
| Intenção de propósito `p2p_payment` chega ao webhook de wallet | Rejeitada; não cria depósito |
| Pagamento reconciliado, entrega incompleta | Alocações permanecem bloqueadas |
| Comprador confirma recepção mas falta prova obrigatória | Fundos permanecem bloqueados |
| Entrega e evidências completas + recepção confirmada | Alocações elegíveis passam a disponíveis uma única vez |
| Upload de comprovativo de payout sem transferência real | Payout não pode ser marcado como pago |
| Admin sem permissão tenta ler dados bancários privados | Acesso negado |
| Comprador consulta pagamento de outro comprador | Acesso negado |

## 7. Como retomar a sessão — primeira sequência

Executar apenas a inspecção inicial, sem alterar ficheiros ou base de dados:

```bash
cd /workspaces/agrilinks || exit 1

echo "===== BRANCH / WORKTREE ====="
git status --short --branch
git rev-parse HEAD
git log -8 --oneline --decorate

echo "===== MIGRATIONS FINANCEIRAS ====="
ls supabase/migrations/*payment* supabase/migrations/*institution* 2>/dev/null | tail -40

echo "===== SERVIÇO DE CHECKOUT ====="
grep -RniE "createAuthorizedRecipientPaymentIntent|getMarketplacePaymentIdempotencyKey|admin_complete_p2p_order|verify_authorized_recipient_payment|create_p2p_order" src supabase/migrations | head -160

echo "===== MIGRATION DO CATÁLOGO ====="
sed -n '1,380p' supabase/migrations/20261130010000_secure_payment_admin_and_institutions.sql

echo "===== MIGRATION DE ALOCAÇÕES ====="
sed -n '1,260p' supabase/migrations/20261123160000_marketplace_payment_allocations_and_release.sql
```

Depois da inspecção, continuar pela **Fase 1**. Não começar por aplicar migrations nem por substituir canais através de find/replace.

## 8. Ficheiros e componentes de referência

- Catálogo e segurança: `supabase/migrations/20261130010000_secure_payment_admin_and_institutions.sql`
- Permissão financeira: `supabase/migrations/20261129231651_add_manage_payments_permission.sql`
- Alocações e libertação: `supabase/migrations/20261123160000_marketplace_payment_allocations_and_release.sql`
- Página administrativa: `src/pages/AdminBankAccounts.tsx`
- Página P2P legada: `src/pages/P2PBeneficiary.tsx`
- Serviço P2P: `src/features/p2p/p2pService.ts`
- Checkout/intent: `src/features/marketplace/marketplaceCheckoutService.ts`
- Webhook handler: `supabase/functions/payment-webhook/`
- Auditoria do ciclo de compra/entrega: `docs/operations/PURCHASE_TO_DELIVERY_AUDIT_2026-11-29.md`
- Documento do catálogo: `docs/operations/FINANCE_ADMIN_INSTITUTION_CATALOGUE_2026-11-30.md`

## 9. Definição de concluído

O P0 financeiro só pode ser declarado concluído quando todos os critérios abaixo tiverem evidência:

- [ ] O comprador paga a uma conta AgriLink activa e verificada.
- [ ] A referência é única e a intenção idempotente.
- [ ] O crédito é confirmado independentemente no banco por actor autorizado.
- [ ] O ledger reconcilia exactamente o valor recebido com produto, frete e obrigações.
- [ ] Fundos ficam bloqueados até entrega e recepção comprovadas.
- [ ] Fornecedor e motorista recebem apenas após payout real confirmado.
- [ ] Cada passo tem auditoria e evidência privada adequada.
- [ ] RLS/RPC/Storage impedem acessos e transições não autorizados.
- [ ] Testes SQL, CI, E2E por perfil e QA passaram.
- [ ] Migration e deployment de produção foram autorizados, aplicados e verificados.
- [ ] Não existem falhas P0 abertas nem divergências financeiras por explicar.

**Estado final nesta passagem:** NÃO CONCLUÍDO. O trabalho está na fase de implementação do catálogo administrativo e desenho/integração do fluxo financeiro seguro. O próximo passo é confirmar o estado real da branch e mapear o checkout central versus o P2P legado antes de alterar o fluxo.
