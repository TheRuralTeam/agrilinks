# Checklist QA e critérios de release

## Antes de abrir PR

- [ ] Descrever problema, causa raiz e comportamento esperado.
- [ ] Identificar componentes frontend, funções backend, migrations e variáveis.
- [ ] Definir perfis afectados e fronteiras de autorização.
- [ ] Adicionar testes unitários/integrados relevantes.
- [ ] Testar loading, vazio, erro, sucesso, timeout e reconexão.
- [ ] Confirmar acessibilidade básica e layouts mobile/desktop.
- [ ] Verificar que não foram introduzidos segredos.

## CI e validações locais

Scripts existentes em `package.json`:
- `npm ci`
- `npm run lint`
- `npm test -- --run` (Vitest; confirmar argumentos suportados pelo projecto)
- `npm run build`
- `npm run type-check:strict`
- `npm run audit:migrations`
- `npm run design:check`

A existência dos scripts não prova que foram executados na release actual. Registar os resultados e logs.

## Testes por perfil

- [ ] Anónimo: só conteúdo público.
- [ ] Comprador: só os seus pedidos, pagamentos e entregas.
- [ ] Fornecedor: só produtos e pré-compras próprias.
- [ ] Motorista: só cargas atribuídas/aceites e dados operacionais necessários.
- [ ] Admin: módulos permitidos pelas permissões efectivas.
- [ ] Financeiro: acesso restrito conforme política financeira.

## Regressão marketplace

- [ ] Listagem e detalhe de produto.
- [ ] Publicação/edição de produto.
- [ ] Pré-compra e consistência de stock.
- [ ] Notificação e histórico de pedidos.
- [ ] Aceitação/rejeição pelo fornecedor.
- [ ] Cálculo e negociação de frete.
- [ ] Pagamento e estado financeiro sem falsa confirmação.
- [ ] Entrega, tracking e comprovativo.

## Critérios de release

Só publicar quando:
- CI aplicável está verde ou excepções estão justificadas e aprovadas;
- migrations foram revistas e aplicadas no ambiente correcto;
- deployment de Production termina Ready;
- smoke tests passam no domínio de produção;
- fluxos E2E críticos passam;
- permissões e isolamento de dados foram testados;
- plano de rollback é conhecido;
- README e registo de release são actualizados.

## Modelo de evidência

Para cada teste, registar:
- ID do teste;
- ambiente e data/hora;
- perfil utilizado (sem expor dados pessoais);
- passos executados;
- resultado esperado e obtido;
- estado PASS/FAIL/BLOCKED;
- referência a log, PR, commit ou captura sanitizada;
- responsável pela validação.

## Relatório executado em 01-12-2026

### Etapa QA-01 — baseline técnico

- **Objectivo:** verificar que o candidato actual compila e passa as validações locais existentes.
- **Resultado:** PASS.
- Evidências:
  - auditoria de migrations: 220 ficheiros, 0 versões duplicadas, 0 nomes fora do padrão, 0 ficheiros vazios;
  - type-check estrito: PASS;
  - Vitest: 27 ficheiros e 112 testes passaram;
  - build de produção: PASS;
  - lint: PASS com 1 aviso preexistente em `src/pages/AdminDashboard.tsx:411`;
  - `git diff --check`: PASS.

### Etapa QA-02 — contrato marketplace manual

- **Objectivo:** provar que o frontend chama os RPC correctos e não confunde estados negativos com sucesso.
- **Resultado:** PASS nos casos automatizados.
- Casos cobertos:
  - resumo de checkout e propagação de erro;
  - lista vazia e erro de beneficiários;
  - intenção manual com chave UUID estável por pré-compra/beneficiário;
  - comprovativo verdadeiro versus resposta `false` por intenção expirada;
  - confirmação de recepção e erro por autorização inválida.
- Evidência: `src/features/marketplace/marketplaceCheckoutService.test.ts`, 5 testes PASS.

### Etapa QA-03 — replay de migrations Supabase local

- **Objectivo:** aplicar todas as migrations numa base vazia e executar os testes SQL do ciclo.
- **Resultado:** BLOCKED.
- Foi encontrado um bloqueador real e corrigido na própria migration:
  - `sync_user_confirmation()` é agora criada antes do trigger que a utiliza;
  - `audit_logs`, `fichas_recebimento` e `messages` são agora inicializados defensivamente antes das políticas que os usam.
- O replay prosseguiu até uma migration posterior, mas parou porque `public.pre_orders` não existe nesse histórico local inicial. As migrations não incluem uma definição base completa dessa tabela antes das migrations que assumem que ela existe.
- **Conclusão:** não é válido afirmar que o SQL foi aplicado ou que os testes SQL passaram. As correções acima devem ser validadas em uma base criada a partir do snapshot real de schema, não apenas por replay parcial.

### Etapa QA-04 — SQL estrutural existente

- **Objectivo:** validar que os fixtures SQL do ciclo foram preparados para evidência, alocação e isolamento de cargas.
- **Resultado:** PARCIAL.
- Existem fixtures para entrega/evidência, alocações manualmente conciliadas e visibilidade de cargas, mas não puderam ser executados sem o banco base.
- A execução é bloqueada até existir um banco isolado com schema de produção ou snapshot completo.

### Etapa QA-05 — perfis e operação real

- **Resultado:** BLOCKED.
- Não foram executados testes com utilizadores reais de comprador, fornecedor, motorista e Admin.
- Não foram aplicadas migrations nem dados em produção.
- Ainda não existem evidência válida de:
  - isolamento RLS por perfil;
  - criação e resposta à pré-compra;
  - cotação aprovada de frete;
  - reconciliação bancária independente;
  - alocação, entrega, recepção e liberação;
  - idempotência após refresh/requisição repetida;
  - testes mobile Android.

## Decisão

O candidato passa na baseline técnica e no contrato frontend novo, mas não está aprovado para release operacional.

Requisitos antes de afirmar que o ciclo funciona:
1. obter ou reconstruir o snapshot completo de schema em banco isolado;
2. aplicar o replay completo sem intervenções manuais;
3. executar os quatro fixtures SQL existentes;
4. testar comprador, fornecedor, motorista, Admin comum, root Admin e utilizador sem relação;
5. executar E2E em Preview com contas preparadas e dados sintéticos;
6. só então aplicar migrations e smoke test em produção.

## Verificação de produção real em 01-12-2026

### Etapa PROD-01 — acesso e estado publicado

- **Resultado:** PASS sem alteração.
- Evidências:
  - Supabase de produção `oqcrfqtlfqwrxxmsjpaf` está ligado e saudável;
  - `https://www.agrilink.ao/` respondeu HTTP 200;
  - `/login` respondeu HTTP 200;
  - `/admindashboard/pagamentos` respondeu HTTP 200, mas isso não prova autorização autenticada.

### Etapa PROD-02 — ledger remoto

- **Resultado:** BLOCKED.
- Confirmado que estas migrations locais do ciclo não constam no ledger remoto:
  - `20261123120000_purchase_delivery_evidence.sql`;
  - `20261123160000_marketplace_payment_allocations_and_release.sql`;
  - `20261124210000_admin_finance_access_control.sql`;
  - `20261130010000_secure_payment_admin_and_institutions.sql`;
  - `20261130100000_financial_p0_reconciliation_and_snapshot.sql`;
  - `20261130110000_restrict_freight_load_visibility.sql`.
- `20261125082808` e `20261125085228` aparecem tanto no código local como no ledger remoto.

### Etapa PROD-03 — Preview

- **Resultado:** BLOCKED.
- A Preview protegida do PR #90 não está publicada; o status Vercel foi `Ignored`.
- A criação de uma branch Supabase Preview foi rejeitada com `402 branching_limit`: `Branching is supported only on the Pro plan or above`.
- Nenhuma branch Preview foi criada e nenhuma migration foi aplicada.

### Etapa PROD-04 — execução com contas reais

- **Resultado:** NOT STARTED.
- Contas autorizadas para uso futuro:
  - comprador: `claudioafonsohenriques8@gmail.com`;
  - fornecedor: `fbelmiro908@gmail.com`;
  - motorista: `chenriques762@gmail.com`.
- Estes testes não foram iniciados porque a versão publicada não contém as migrations do ciclo e não existe Preview executável.
- Nenhuma transferência bancária, reconciliação, pagamento, liberação de fundos ou movimento financeiro foi executado.

## Execução avançada em produção real em 01-12-2026

### Backup e segurança

- Resultado: PASS.
- Backup do schema público:
  - ficheiro privado fora do repositório;
  - SHA-256 `f3269516984534525fc282ed6c0054ec7beadb7d592a96f588805dd3241dd2ef`;
  - tamanho aproximado 649 KB.
- Backup dos dados públicos:
  - ficheiro privado fora do repositório;
  - SHA-256 `8f1f9c0c875dfb502421b7d7126ce9e357c5b11560733575fab867642711f45d`;
  - tamanho aproximado 42 MB.
- Nenhum backup contém credenciais ou foi colocado no repositório.

### Migrations aplicadas em produção

- Resultado: PASS para as migrations listadas abaixo.
- Aplicadas:
  - `20261123120000_purchase_delivery_evidence.sql`;
  - `20261123160000_marketplace_payment_allocations_and_release.sql`;
  - `20261124210000_admin_finance_access_control.sql`;
  - `20261129231651_add_manage_payments_permission.sql`;
  - `20261130010000_secure_payment_admin_and_institutions.sql`;
  - `20261124180000_three_party_freight_negotiation.sql`;
  - `20261124190000_supplier_driver_commissions.sql`;
  - `20261124200000_marketplace_commissions.sql`;
  - `20261130100000_financial_p0_reconciliation_and_snapshot.sql`;
  - `20261130110000_restrict_freight_load_visibility.sql`.
- Foram corrigidas antes da reaplicação duas incompatibilidades reais:
  - tipos de retorno antigos em RPCs de frete/pagamento;
  - ambiguidade de `pre_order_id` no resumo financeiro.

### Fluxo ponta a ponta das contas autorizadas

- Comprador: Claudio, `afaf83fb-f1f3-42e9-b56e-68e4368d90e6`.
- Fornecedor: Feliciano, `75082477-1aa7-4e80-a86a-e8b8aed279b6`, corrigido de `agente` para `agricultor` pela RPC administrativa.
- Motorista: Chenriques, `c6e3c670-7db5-4c94-9260-33f857576634`, corrigido de perfil vazio para `motorista`, com capacidade 5000 kg.
- Pré-compra criada: `dc632bbf-ccb6-40c9-93e6-3b4ef6517000`.
- Quantidade: 40 kg de Ananás.
- Total do produto: 23800 AOA.
- Resultado do aceite pelo fornecedor: PASS.
- Carga criada: `8d925292-c04d-4da1-aa86-038b1799251e`.
- Proposta do motorista: 5000 AOA.
- Aprovação do comprador: PASS.
- Comissão de frete configurada: 8.50%.
- Total do checkout: 28800 AOA.

### Gates financeiros e de entrega testados

- Resultado: PASS.
- Checkout bloqueado por beneficiário não verificado:
  - estado `payment_ready=false`;
  - motivo `WAITING_PAYMENT_RECIPIENT`.
- Handover do fornecedor bloqueado antes do pagamento:
  - erro observado `The order must be paid before the supplier releases the goods`.
- Confirmação de recepção bloqueada sem evidência:
  - erro observado `The driver must submit valid delivery evidence before receipt confirmation`.
- Nenhum comprovativo do comprador marcou a operação como paga.
- Nenhum fornecedor, motorista ou comissão recebeu pagamento.
- Nenhuma alocação financeira foi criada por uma confirmação bancária falsa.

### Beneficiário bancário

- Resultado: BLOCKED.
- Beneficiário `36eb20c4-dbb3-4f2f-9ccb-aa3bc743ee95` continua `active=false`, `verified_at=NULL` e não arquivado.
- Evidência apresentada (`ref-00923-AgriLink`) não constitui evidência bancária independente.
- Instituição indicada como `AgriLink` não substitui confirmação da conta por um banco externo.
- Por segurança, o beneficiário não foi ativado e não houve transferência real.

### Estado final

- Pré-compra e carga permanecem em estado de QA manual até decisão de limpeza ou continuação.
- O pacote frontend passou em:
  - 112 testes;
  - strict type-check;
  - build;
  - `npm audit` com 0 vulnerabilidades.

## Revalidação de migrations e P2P em 02-12-2026

### Etapa QA-06 — validação estática local

- **Objectivo:** detectar erros de sintaxe nas migrations e testes SQL, validar a estrutura local e repetir os gates de frontend.
- **Resultado:** PASS estático e PASS no replay financeiro/P2P isolado; a reconciliação do ledger continua BLOCKED.
- Evidências:
  - auditoria: 228 migrations, sem versões duplicadas, nomes inválidos ou ficheiros vazios;
  - parser PostgreSQL: 228 migrations e 10 testes SQL analisados; 238/238 scripts passaram;
  - parser PL/pgSQL: 382 funções e blocos `DO` analisados; 0 erros;
  - schema-only dump de produção restaurado numa base PostgreSQL isolada, sem dados de utilizadores;
  - 11 migrations financeiras/P2P locais passaram sequencialmente sobre esse snapshot, incluindo as migrations de comprovativo, reconciliação e convite de beneficiários;
  - cinco testes SQL P2P/financeiros passaram: comprovativo e confirmação do beneficiário, nomeações, correspondência de destino, gate manual fechado e controlos financeiros;
  - Vitest: 30 ficheiros e 133 testes passaram;
  - TypeScript estrito e build: PASS;
  - ESLint: sem erros; permanece 1 aviso em `src/pages/AdminDashboard.tsx:416`;
  - `git diff --check`: PASS.
- O replay comprova compatibilidade estrutural com o snapshot e execução dos DDLs em clone, não comprova comportamento com contas reais, transferências bancárias, RLS completa por perfil ou deploy.

### Etapa QA-07 — defeito histórico de sintaxe

- A migration `20261008073000_harden_pre_order_response_lifecycle.sql` continha três corpos PL/pgSQL delimitados por `$` isolado, que não é um delimitador dollar-quoted válido.
- Foi corrigida localmente para usar `$$` nos três corpos; não houve alteração dos comandos internos nem aplicação à base de dados.
- O replay de schema confirmou que a correcção permite executar essa migration no clone. A equivalência com o SQL remoto ainda deve ser tratada como uma decisão de reconciliação, não presumida a partir dos nomes das funções.
- O replay encontrou e corrigiu em `20261202140600_p2p_payment_proof_and_beneficiary_receipt.sql` uma incompatibilidade de retorno de `get_my_p2p_operations()`. O RPC existente devolvia 13 colunas e a nova definição devolve 17; a migration agora faz `DROP FUNCTION` sem `CASCADE` e recria o RPC dentro da transacção. O clone não mostrou dependências SQL dessa função e os privilégios são reaplicados pela migration.

### Etapa PROD-06 — reconciliação do ledger

- **Resultado:** BLOCKED; nenhuma escrita em produção.
- A leitura read-only do ledger encontrou 235 versões remotas (de `20251022110852` a `20261202161442`) e recuperou os SQLs remotos para comparação. O repositório tem 228 migrations locais: 73 IDs coincidem, dos quais 69 são lexicalmente equivalentes e 4 têm conteúdo divergente; há ainda 87 correspondências lexicais candidatas sob timestamps diferentes.
- As quatro divergências de mesmo ID identificadas são `20261009120808`, `20261101010028`, `20261125082808` e `20261125085228`. As 87 correspondências sob IDs diferentes e estas divergências ainda não foram reconciliadas uma a uma, nem autorizam renomear ou reparar entradas automaticamente.
- As diferenças verificadas incluem: blocos Vault/cron presentes só no ficheiro local de `20261009120808`; um `COMMIT` local extra em `20261101010028`; diferenças extensas no workflow de destinatários em `20261125082808`; e funções adicionais remotas em `20261125085228`. Não aplicar nenhuma destas versões até uma decisão explícita sobre o SQL que já está no ledger.
- O schema remoto consultado ainda não contém as novas colunas de comprovativo e confirmação do beneficiário da migration local `20261202140600`. O RPC existente `get_my_p2p_operations()` tem retorno de 13 colunas; a nova versão local tem 17.
- A consulta de dependências em produção não encontrou objectos SQL dependentes de `get_my_p2p_operations()`. A migration usa `DROP FUNCTION` sem `CASCADE`, portanto falhará em vez de apagar dependências inesperadas.
- No clone, o gate P2P manual está fechado por constraint (`enabled IS FALSE`) e o RPC administrativo rejeita activá-lo sem fornecedor de custódia. Em produção, a tabela de configuração e a função do gate ainda não existem; o RPC legado `create_p2p_order(uuid,text)` está sem `EXECUTE` para `authenticated`. Logo, o checkout P2P não está actualmente operacional em produção e não foi reaberto nesta validação.
- Não foram feitos `db push`, `migration repair`, alterações de dados ou deploy durante esta reconciliação. O replay isolado e os testes SQL passaram, mas a reconciliação migration-a-migration e uma decisão sobre cada divergência continuam pendentes; por isso, nenhuma migration foi aplicada em produção.
