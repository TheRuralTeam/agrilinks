# Auditoria do workflow transversal de aprovações administrativas — 2026-12-17

## Estado e limites desta auditoria

Auditoria read-only do esquema Supabase de produção e do código na branch `main` (base `91a1980366eae1bfc31cb67d0af5522315932f4a`). Nenhum registo de utilizador, decisão, conta, destinatário, pagamento ou estado operacional foi alterado. Nenhuma migration foi aplicada em produção. Este documento regista o diagnóstico e o contrato de implementação; não declara o workflow transversal implementado.

A branch `fix/checkout-payment-catalogue-p2p-20261217` continha inicialmente os quatro commits da PR #140; após a documentação e a camada inicial de ledger, está nove commits à frente de `main`, sem divergência na última comparação.

## Regra de negócio transversal

Uma decisão administrativa registada é partilhada e visível a todos os administradores autorizados. Um segundo administrador não deve receber o mesmo item como se a primeira análise nunca tivesse ocorrido. Deve consultar a decisão anterior, o autor, a data, a justificação e as evidências e, quando a política da entidade exigir controlo de duas pessoas, confirmar ou rejeitar uma etapa distinta.

A decisão inicial e a segunda validação são eventos separados. Rejeitar a segunda etapa não apaga nem reescreve a primeira aprovação; bloqueia a progressão operacional e mantém ambas as decisões no histórico. Uma nova submissão após alteração material dos dados inicia uma nova revisão/versionamento, sem apagar o histórico anterior.

A aprovação administrativa nunca substitui KYC, confirmação bancária independente, revisão de custódia, reconciliação financeira ou outros requisitos técnicos/legais. Cada dimensão mantém o seu próprio estado e critérios.

## Inventário confirmado em produção

### Funções administrativas de aprovação/revisão

- Produtos: `admin_approve_product(uuid)`, `admin_reject_product(uuid,text)`. As implementações observadas apenas alteram `products.status` quando está `pending_approval`; não registam actor, timestamp ou histórico próprio no mesmo fluxo.
- Cartas de condução: `admin_review_driver_license(uuid,text,text)`; usa `driver_licenses` e histórico `driver_license_reviews`. O estado pode ser aprovado/rejeitado/reaberto; a UI apresenta histórico, mas a RPC ainda é uma decisão directa, não uma segunda etapa.
- Veículos: `review_driver_vehicle(uuid,text,text)`; usa `driver_vehicles` e histórico `driver_vehicle_reviews`. A UI permite aprovar, reprovar e reabrir revisão; precisa de política de segunda validação e apresentação clara do primeiro revisor.
- P2P: `admin_review_p2p_beneficiary_application_with_level(uuid,text,smallint,text,text)`, `admin_verify_p2p_bank_account(uuid,text,text)` e `admin_set_p2p_verification_level(uuid,smallint,text)`. A aprovação de candidatura está separada da activação operacional/KYC/conta bancária. A RPC legacy `admin_review_p2p_beneficiary_application` existe no catálogo, mas a migration de segurança revoga o seu EXECUTE para `authenticated`; manter essa revogação.
- Beneficiários de payout: `admin_review_marketplace_payout_beneficiary(uuid,text,text)`; tem auditoria própria em `marketplace_payout_audit`, requisitos KYC e regras de idempotência/estado.
- Destinatários de pagamento/custódia: `admin_review_payment_recipient_custody(uuid,text,text,text,text)`; tem evento de custódia em `private.payment_recipient_custody_events` e requisitos de independência, evidência e segregação de funções.
- Fornecedores de sourcing: `set_sourcing_supplier_verification(uuid,text,text)`; altera `sourcing_supplier_leads.verification_status` e guarda actor/data na própria linha, mas requer trilho de decisões consistente.
- Existem ainda funções de verificação de destinatários, reconciliação financeira e revisão de cotações. Não devem ser confundidas com aprovação genérica: confirmação de crédito bancário exige evidência bancária independente e não pode ser reduzida a um botão de aprovação.

### Filas e visibilidade

- `admin_list_pending_p2p_bank_accounts()` filtra apenas contas bancárias com `active = false` e `verified_at IS NULL`. Uma conta verificada sai da fila pendente; a interface deve também disponibilizar uma consulta explícita de contas verificadas/rejeitadas e apresentar quem decidiu.
- `admin_list_marketplace_payout_beneficiaries(text)` já permite filtros `pending`, `verified`, `rejected`, `disabled` e `all`; a UI apresenta Pendentes e Verificados, mas a decisão e o histórico completo precisam de ser mais explícitos.
- `admin_list_payment_recipient_custody()` apresenta estados de custódia e os campos de revisor/data, mas a interface deve distinguir primeira revisão de segunda validação.
- Cartas e veículos têm filtros por estado e histórico específico; falta representar a fila de segunda validação separadamente, sem duplicar o item na fila de aprovação inicial.

## Âmbito da implementação transversal nesta entrega

Ficam incluídos: produtos; cartas e veículos de motoristas; candidaturas e contas bancárias P2P; beneficiários de payout; destinatários de pagamento e revisão de custódia. O AgriLink Sourcing fica expressamente fora desta entrega: mantém o fluxo actual, sem alterações às suas RPCs, filas ou regras de aprovação. O trigger de auditoria já existente no ledger pode continuar a registar alterações do sourcing, mas isso não significa que o workflow de duas etapas esteja implementado nesse domínio.

A reconciliação financeira e a confirmação independente de crédito bancário continuam fora de qualquer aprovação administrativa genérica; mantêm os seus próprios controlos e evidências.

## Contrato de dados e estados pretendido

Cada processo administrativo deverá expor, no mínimo:

- Identidade estável do processo e versão/revisão dos dados analisados.
- Tipo de entidade, identificador, etapa de aprovação e estado da etapa.
- Actor, timestamp, decisão, motivo e referências às evidências.
- Referência à decisão anterior e indicação de conflito/segregação de funções.
- Estado derivado da progressão administrativa, separado do estado de elegibilidade operacional.

Estados de fila não devem colapsar dimensões independentes. Pelo menos:
- `pending_initial_review`: ainda não analisado.
- `awaiting_second_review`: primeira decisão aprovada; aguarda confirmação independente.
- `approved`: etapas administrativas obrigatórias concluídas.
- `rejected`: etapa decisória reprovada, com motivo e autor.
- `needs_information`: devolvido para correcção, sem apagar decisões anteriores.
- `suspended` / `revoked`: controlo operacional posterior, não uma reescrita da aprovação inicial.

As políticas podem definir entidades que não exigem dupla validação. A exigência deve ser explícita por tipo de processo/etapa; nunca inferida pela UI. Para processos críticos (custódia, destinatários de cobrança, contas bancárias, payout, operadores P2P e reconciliação financeira), a independência entre actores deve continuar obrigatória onde já existe ou onde a política de risco a exigir.

## Sequência de implementação

1. Completar o inventário de todas as RPCs, triggers, tabelas de revisão, rotas e componentes administrativos, abrangendo apenas os domínios definidos no âmbito desta entrega; sourcing, processos genéricos de utilizadores/encomendas e suporte ficam fora deste ciclo.
2. Definir o modelo append-only comum de processos/etapas/eventos, com RLS, permissões por domínio, imutabilidade de eventos e restrição de leitura de evidências sensíveis.
3. Integrar cada RPC de decisão com o modelo comum, preservando validações de domínio, locks, idempotência, constraints, funções legacy revogadas e segregação de funções.
4. Alterar cada fila/UI para mostrar estado actual, decisão anterior, autor/data, motivo/evidências e fila distinta de segunda validação. Não alterar ícones, identidade visual ou estrutura visual já aprovada sem necessidade funcional.
5. Acrescentar testes SQL de transições, concorrência, dupla decisão, actor repetido, rejeição da segunda etapa, alteração material de dados, RLS e permissões; testes unitários/componentes e E2E por perfil administrativo.
6. Comparar o schema esperado com produção, reconciliar histórico de migrations e validar em ambiente isolado/Preview. Aplicação em produção e deploy Vercel permanecem bloqueados até autorização explícita e validação integral.

## Critérios de aceitação obrigatórios

- Dois administradores consultam o mesmo estado persistido e veem a mesma primeira decisão e o seu autor/data.
- Uma aprovação inicial nunca reaparece como aprovação inicial pendente.
- A segunda validação é atribuída a actor diferente quando a regra de duas pessoas se aplica.
- O mesmo actor não pode satisfazer duas etapas independentes.
- Rejeição posterior preserva a decisão inicial e regista motivo/actor/data.
- Alteração de dados sensíveis invalida apenas as etapas afectadas e abre nova revisão/versionamento; não elimina o histórico.
- Uma aprovação administrativa não activa por si só contas, operadores, pagamentos, payouts ou destinatários.
- Chamadas directas às RPCs obedecem às mesmas regras que a UI; não basta esconder botões.
- Eventos de auditoria são append-only e não podem ser alterados/apagados por administradores comuns.
- Todas as migrations têm replay limpo; testes de regressão e de permissões passam antes de merge.

## Bloqueios conhecidos

- A branch da PR #140 continua sem validação integral; não foi feito merge nem publicação. A consulta de PRs nesta sessão não devolveu um registo aberto correspondente, pelo que o estado do pedido de revisão deve ser confirmado no GitHub.
- Não foi executado E2E autenticado no painel para as RPCs P2P.
- O conector GitHub não forneceu evidência de Preview Vercel para esta branch.
- Esta auditoria não aplicou alterações ao Supabase de produção.


## Implementação incremental registada na branch — 2026-12-17

Foi adicionada a migration `20261217030000_admin_approval_event_ledger.sql` e o teste estrutural `supabase/tests/admin_approval_event_ledger.test.sql`.

A migration cria um ledger privado e append-only de eventos de decisão, com captura por triggers em oito domínios existentes: produtos, cartas, veículos, candidaturas P2P, contas bancárias P2P, beneficiários de payout, destinatários de pagamento/custódia e fornecedores de sourcing (apenas captura de auditoria já existente; fora do workflow de duas etapas desta entrega). A consulta é feita por RPC administrativa, com actor, nome, estado anterior/novo, motivo, referência de evidência e timestamp. A tabela e a função interna de captura não ficam directamente acessíveis aos clientes.

**Limite importante desta entrega:** este ledger é a camada comum de auditoria, não implementa ainda a segunda validação nem altera o estado operacional para aguardar essa validação. As RPCs de domínio continuam a executar as regras actuais. Também não foi ainda integrada a apresentação do histórico/fila transversal no painel React. Portanto, não se deve considerar o requisito de duas pessoas concluído nem activar esta migration em produção.

### Validação desta etapa

- Migration e teste SQL foram adicionados à branch.
- O esquema de produção foi consultado apenas em leitura para confirmar as colunas usadas e os oito domínios.
- A migration não foi aplicada à produção nem a uma branch isolada; não foi executado replay PostgreSQL.
- O teste SQL foi criado, mas ainda não foi executado.
- Não foram executados testes frontend/E2E nem CI.
- A migration precisa de replay e revisão SQL antes de ser considerada pronta para merge.

### Próximos passos obrigatórios

1. Executar replay da migration num Supabase branch isolado e corrigir qualquer incompatibilidade.
2. Ligar cada RPC de decisão à máquina de estados de duas etapas, com política explícita por domínio e actor distinto, sem perder validações/locks/efeitos de domínio.
3. Preservar a primeira decisão quando a segunda validação for rejeitada e impedir a progressão operacional até completar as etapas exigidas.
4. Adicionar RPCs/filas para `pending_initial_review`, `awaiting_second_review`, `approved`, `rejected`, `needs_information`, `suspended` e `revoked`.
5. Integrar o histórico e a segunda validação no painel Admin, mantendo os componentes visuais existentes.
6. Executar testes SQL de runtime, RLS, grants, concorrência, actor repetido, rejeição da segunda etapa e alterações materiais; executar testes frontend e E2E com dois administradores distintos.
