# AgriLink — consolidação de release e plano de aplicação única

**Data da verificação:** 15-12-2026  
**Repositório:** `TheRuralTeam/agrilinks`  
**Projecto Supabase:** `oqcrfqtlfqwrxxmsjpaf`  
**Branch de consolidação:** `release/production-consolidation-20261215`  
**Base funcional:** `feat/chat-independent-cleanup-worker-20261215` (`8d358e0e8aa5dce58d70b7734444c9393cc4eef6`)

## 1. Objectivo

Preparar uma única entrega integrada para aplicação controlada em produção, evitando merges e deployments sucessivos. Este documento distingue o que já está na branch, o que já foi aplicado no Supabase, o que está apenas preparado e o que ainda não pode ser activado com segurança.

**Esta branch é uma consolidação de release candidate, não uma autorização automática para produção.** A validação de browser multi-conta, a revisão criptográfica e a aceitação financeira real continuam a ser gates.

## 2. Conteúdo já incluído na branch

### Chat — PRs #135 e #136

A comparação GitHub entre `integration/chat-e2ee-on-current-main-20261215` e `feat/chat-independent-cleanup-worker-20261215` confirmou que a #136 contém a base da #135 e acrescenta 12 commits, sem commits em falta da #135.

Incluído:
- replies e referências de mensagens;
- apagar para mim e apagar para todos;
- tombstones e fila durável de remoção de anexos;
- validação de caminhos e bucket `chat-files`;
- Edge Function autenticada de processamento;
- worker agendado independente, com RPCs de claim/complete/fail;
- agendamento via `pg_cron`/`pg_net` e segredo lido de Supabase Vault;
- testes SQL, verificações CI e documentação de activação.

Estado dos workflows no SHA #135 e no SHA #136 consultados:
- CI: sucesso;
- Supabase clean migration replay: sucesso;
- Driver freight notification SQL: sucesso.

A verificação Vercel da #136 falhou por limite de builds (`build-rate-limit`). Isto não é falha do CI nem do replay e não será contornado com deployments repetidos.

**Não incluído / não certificado:** runtime MLS/grupos E2EE, revisão criptográfica independente, E2E entre duas contas/dispositivos e teste real do worker em Storage. Grupos MLS permanecem desactivados.

### Pré-compra — PR #131

A migration `20261213193000_snapshot_marketplace_pre_order_unit.sql` e o teste `supabase/tests/pre_order_unit_snapshot_contract.test.sql` já estão presentes na branch de consolidação. O contrato não introduz expiração temporizada: `reservation_expires_at` fica NULL, e o teste verifica o trigger histórico `trg_pre_order_no_expiration`.

Não duplicar nem reaplicar esta migration se o ledger remoto já a representar por outra versão. Confirmar a equivalência semântica antes de qualquer aplicação.

### Stock e pagamento — PR #134

A correcção `fix_marketplace_stock_payment_lifecycle` foi aplicada ao Supabase remoto e consta do ledger com versão `20261215020637`. O teste de contrato de reserva após confirmação bancária foi executado após a aplicação sem erro reportado.

Divergências históricas de stock anteriormente identificadas não foram corrigidas por estimativa. Não executar UPDATE de quantidades sem reconciliação individual e evidência documental.

## 3. PRs abertas: decisão de consolidação

| PR | Tema | Decisão |
|---|---|---|
| #130 | Auditoria/hardening Marketplace, KYC, custódia, histórico, fretes, frontend e migrations | Não fazer merge integral. Branch divergiu da main, está 400 commits à frente e 4 atrás; contém 66 ficheiros e migrations com sobreposição com estado remoto. Recuperar ficheiro a ficheiro após comparação semântica e validação no HEAD actual. |
| #131 | Snapshot de unidade e ausência de expiração | Código e contrato já presentes nesta branch; evitar cherry-pick duplicado. |
| #133 | Runbooks e matriz E2E | PR documental baseada em snapshot antigo. Reaproveitar apenas conteúdo revisto; actualizar referências e estados antes de integrar. |
| #135 | Chat E2EE | Já incorporada na #136; não integrar novamente. |
| #136 | Worker de limpeza agendada | Base técnica desta branch; ainda requer activação e validação operacional. |
| #129 | Modernização original de chat | Substituída pela integração #135/#136; não integrar novamente. |
| #122 | Design System | PR aberta; comparar com UI actual e recuperar apenas diferenças ainda ausentes. |
| #118, #116, #115, #111, #109, #107 | Tipos, APK, recuperação DB, segurança e replay | Branches antigas e não mergeáveis; não fazer merge directo. Extrair correcções ainda ausentes depois de comparação por ficheiro e testes actuais. |
| #102, #98, #96, #92, #90, #86, #80, #77 | Isolamento DB, veículos, P2P, checkout, ciclo compra-entrega, tracking, settlement e beneficiários | Branches com bases antigas/dependências. Recuperação selectiva obrigatória; não integrar a história completa das branches. |
| #78, #76, #75, #74, #73, #72, #68, #61, #40, #37, #36 | Políticas, entrega, Clean Code, branding, preços, firewall/logística e auditorias | Auditar por conteúdo e sobreposição com a main. PR antiga não equivale a código pendente. |
| #11, #14, #15, #4 | Agro-inteligência, PWA, mapa e firewall | Dependências/configuração própria; manter fora da activação do Marketplace até validação funcional e de fornecedores. |

## 4. Estado do Supabase remoto observado

- 275 migrations no ledger consultado.
- `fix_marketplace_stock_payment_lifecycle`: aplicada.
- Migrations do chat (`20261213000000`, `20261213000100`, `20261213000200`): não encontradas no ledger consultado.
- Migration do worker (`20261215130000`): não encontrada no ledger consultado.
- Não foi executado `db push`, `migration repair` nem aplicação global de migrations.
- Nenhuma alteração de dados financeiros foi criada nesta preparação.

O clean replay verde demonstra que a sequência da branch constrói uma base vazia. Não demonstra equivalência do catálogo remoto nem autoriza aplicar migrations pendentes.

## 5. Sequência única de aplicação

### Fase A — fechar o código

1. Comparar os 66 ficheiros da #130 com a main e classificar cada alteração: já integrada, ainda necessária, substituída, conflitante ou não segura.
2. Recuperar as alterações válidas de frontend, serviços, testes e migrations para esta branch, sem reintroduzir versões antigas.
3. Reconciliar migrations por definição de objectos e ledger; criar migrations forward-only apenas quando necessário.
4. Integrar documentação #133 após actualizar datas, estados e referências.
5. Comparar e recuperar alterações relevantes das restantes branches abertas.
6. Executar CI, clean replay, testes SQL, TypeScript, lint, Vitest e build no SHA final.

### Fase B — fechar validação funcional

1. Marketplace por papéis: comprador, fornecedor, motorista, agente e administrador.
2. Compra/aceitação sem reserva prematura; crédito bancário independente; stock atómico; cancelamento; frete; recolha; entrega; reconciliação e allocations.
3. Testes concorrentes, idempotência, retry, RLS e RPCs directamente invocadas.
4. Chat com duas contas e dispositivos, Storage, tombstone, retry e worker agendado.
5. Revisão de segurança das funções SECURITY DEFINER, grants, RLS e secrets.
6. Push real de ponta a ponta e QA cross-browser.

### Fase C — janela única de produção

Ordem proposta, sujeita ao diff final e à aprovação dos gates:
1. Provisionar o mesmo segredo aleatório forte no Supabase Edge Function secrets e no Vault como `chat_cleanup_cron_secret`, sem o colocar no Git ou em mensagens.
2. Publicar a Edge Function `process-chat-attachment-deletions` e a função `process-chat-attachment-deletions-cron`.
3. Aplicar apenas migrations de chat/worker previamente aprovadas, respeitando dependências e verificando o ledger antes/depois.
4. Testar um job controlado e verificar remoção no Storage, idempotência, retry e ausência de acesso após tombstone.
5. Executar os testes de aceitação do Marketplace e validar operações bancárias reais autorizadas.
6. Fazer uma única publicação web depois dos gates funcionais/backend, sem deployments de tentativa enquanto a quota Vercel estiver bloqueada.

## 6. Bloqueios reais para declarar produção concluída

- A #130 não pode ser integrada integralmente: 400 commits à frente e 4 atrás da main, com migrations parcialmente representadas no ledger remoto e alterações históricas de catálogo.
- Chat ainda sem E2E multi-conta/dispositivo e revisão criptográfica independente.
- Worker ainda não provisionado/publicado/testado no Supabase.
- Migrations de chat ainda não aplicadas em produção.
- Pagamentos dependem de destino institucional e confirmação bancária real; não fabricar conta, comprovativo, crédito ou allocation.
- Vercel reportou limite de build. Não repetir deploys nem assumir que a publicação web ocorreu.
- O estado de cada PR antiga tem de ser comparado com o código actual; não se pode inferir que toda PR aberta representa trabalho pendente.

## 7. Checklist final

- [ ] Recuperação selectiva da #130 concluída e revista.
- [ ] PR #133 actualizada e incorporada.
- [ ] Branches antigas auditadas por diff, com alterações válidas recuperadas.
- [ ] CI verde no SHA final.
- [ ] Clean replay verde no SHA final.
- [ ] Testes SQL/runtime e testes de concorrência aprovados.
- [ ] Revisão RLS/ACL/SECURITY DEFINER aprovada.
- [ ] E2E Marketplace por todos os papéis aprovado.
- [ ] E2E chat multi-conta/dispositivo aprovado.
- [ ] Worker cron validado no Storage.
- [ ] Push real validado.
- [ ] Aceitação financeira com reconciliação bancária real.
- [ ] Plano de aplicação e rollback específico revisto.
- [ ] Uma única janela de aplicação e publicação autorizada.

**Estado desta branch:** consolida a base actual de chat (#135/#136), mantém o contrato de pré-compra já presente e documenta a estratégia de recuperação selectiva. Ainda não é a entrega completa de todas as PRs abertas nem está autorizada para aplicação remota.


## Adenda de reconciliação — 15-12-2026, após validação adicional

### Evidência GitHub

- O HEAD anterior da consolidação concluiu com sucesso CI, Supabase clean migration replay e Driver freight notification SQL.
- A recuperação do PR #130 foi feita por comparação, não por merge integral. Os principais ficheiros Web de frete, propostas, tracking offline, AdminBankAccounts, MyPurchases, Profile, ProximasCargas e SupplierOrders já têm o mesmo conteúdo/blob na branch de release e na branch de auditoria #130; não devem ser reaplicados.
- A migration de snapshot comercial da pré-compra e o teste de contrato na branch de release já incluem a regra sem expiração temporizada e o teste do trigger `trg_pre_order_no_expiration` (correcção proposta no PR #131). Não duplicar esses ficheiros.
- A documentação operacional e a matriz financeira/E2E do PR #133 foram incorporadas nesta branch e indexadas em `docs/README.md`. As datas/estados internos desses documentos são snapshots históricos; esta adenda e a secção de estado remoto prevalecem.
- PR #130 não deve ser merged integralmente: contém histórico divergente e alterações que já foram integradas por outras linhas de trabalho.

### Verificação read-only do Supabase

Consultas efectuadas ao projecto `oqcrfqtlfqwrxxmsjpaf`; nenhuma escrita foi executada:

- A assinatura legada de 5 argumentos de `submit_freight_quote` não existe.
- A assinatura actualmente instalada de `submit_freight_quote` é a variante de 15 argumentos, com coordenadas resolvidas, veículo, coordenadas snapped e confirmação explícita do motorista.
- `public.freight_load_proposals` existe e contém 8 registos no instante da consulta.
- `pre_orders.product_unit_snapshot` e o trigger `trg_pre_order_no_expiration` existem.
- `payment_allocations` e `payment_intents` existem; ambas tinham 0 registos no instante da consulta.
- A projecção de custódia dos destinatários apresentava 2 `approved` e 2 `pending_review`; isso não prova que a conta institucional central esteja pronta para cobrança.
- Não foram encontradas tabelas de fila de eliminação de anexos de chat; a RPC de pedido de eliminação e o cron agendado também não existem.
- A lista de Edge Functions não continha os workers de limpeza de anexos de chat.

Estas contagens são um snapshot e não constituem certificação E2E. Não foram criados pagamentos, allocations, destinatários, referências bancárias ou dados sintéticos em produção.

### Estado dos workflows após a actualização documental

O commit mais recente da branch iniciou novos workflows de CI, clean replay e Driver freight notification SQL. O estado desses workflows deve ser confirmado no SHA mais recente antes de retirar o Draft.

### Decisão actual

A recuperação selectiva de #130 e #131 e a incorporação documental de #133 estão representadas na branch. A integração do chat #135/#136 continua apenas no Git; as migrations/Edge Functions de chat e worker não foram aplicadas. Não autorizar merge final, aplicação remota ou publicação enquanto não forem concluídos os testes E2E por dois utilizadores/dispositivos, a validação criptográfica do escopo suportado, o ensaio real do worker Storage e a aprovação do destino financeiro institucional.


### Disposição selectiva das restantes PRs abertas

- **#129:** não integrar a branch antiga. A implementação recente #135/#136 substitui a linha antiga; MLS/grupos continuam desactivados e sem certificação.
- **#133:** documentação operacional integrada nesta branch.
- **#131:** contrato de pré-compra sem expiração já está no conteúdo da branch de release e passou a constar dos testes de replay; não duplicar.
- **#118:** correcção pontual de tipo Lucide; verificar se o tipo actual já a absorveu antes de qualquer cherry-pick. Sem evidência de regressão activa.
- **#115 / #107 / #111 / #61:** branches antigas de reconstrução de schema, ledger e baseline. Não importar migrations históricas nem alterar o ledger; a linha actual tem clean replay verde e migrations forward já registadas no remoto.
- **#98:** a produção ainda não tem colunas de documentos/fotografias/revisão de veículos em `driver_vehicles`. A branch propõe onboarding ecrã/Storage, mas a implementação é antiga e exige revisão de RLS, bucket privado, fluxo de aprovação e compatibilidade com o modelo actual antes de integrar.
- **#96:** o UI de arquivo de recibos P2P/payout/reconciliação não está completo na linha actual; as tabelas de arquivo consultadas não existem no remoto. Não integrar componentes que chamam backend ausente. Requer modelo de arquivo, migração, Storage privado, ACL e testes antes.
- **#90:** alteração remanescente é documental; não há código funcional único a recuperar.
- **#86:** contém uma aplicação Android e componentes Web de tracking/entrega. O Android fica fora do release Web-first. O backend actual já tem `freight_delivery_evidence` e `freight_load_location_history`; os componentes Web antigos precisam de revisão contra os RPCs e estados actuais antes de qualquer integração.
- **#80:** a confirmação de entrega do motorista já está presente na definição actual de `advance_freight_load_status`; não importar migration antiga sem diff semântico.
- **#78:** restrição de leitura de produtos para suporte está no ledger remoto; não duplicar.
- **#77:** interface antiga de métodos de pagamento e Edge Function de gate não deve ser importada por cima do fluxo actual de AdminBankAccounts/custódia; rever apenas funcionalidades únicas após confirmar contratos actuais.
- **#76 / #75:** evidência de entrega, payouts e migrations antigas estão ultrapassadas pelo modelo e pelas migrations forward actuais; reutilizar apenas requisitos/testes, nunca importar migrations antigas.
- **#74:** refactor antigo remove páginas e altera rotas de forma incompatível com a main actual; rejeitado para integração.
- **#102 / #36:** branches muito divergentes com alterações amplas de reconstrução/UX/offline; não fazer merge. Extrair apenas requisitos ainda válidos em trabalho separado.
- PRs antigas não listadas nesta síntese permanecem sujeitas a comparação por ficheiro; estado aberto não significa código pendente.

### Novas lacunas confirmadas por catálogo

- `driver_vehicles` não contém colunas de caminhos de documentos, fotos ou revisão; onboarding documental avançado de veículos não está aplicado.
- Não existem tabelas de arquivo de recibos financeiros/payouts consultadas pela PR #96.
- A tabela de evidência de entrega e o histórico GPS existem; a presença das tabelas não substitui a prova de fluxo UI/E2E.
- A RPC de transição de frete inclui a confirmação de entrega do motorista.


## Estado operacional revalidado — 15-12-2026, 14:40 UTC

Esta secção prevalece sobre snapshots anteriores deste documento.

### Migrations e serviços já presentes no Supabase

O ledger remoto contém as alterações de chat e worker, gestão documental de veículos, arquivo financeiro, submissão de dados bancários de payout e estado de beneficiários. A consulta read-only confirmou:

- RPC `submit_my_marketplace_payout_bank_details`, `review_driver_vehicle`, `archive_financial_receipt` e `get_my_marketplace_payout_beneficiary_status_v2` presentes.
- Quatro campos de documento/fotografia de veículos presentes.
- Tabela `financial_receipt_archives` presente; o tipo `marketplace_payout` é arquivado nessa tabela comum, não numa tabela separada `marketplace_payout_receipts`.
- Fila de eliminação de anexos presente, sem itens pendentes.
- Segredo `chat_cleanup_cron_secret` presente no Vault.
- Cron `agrilink-chat-attachment-cleanup` activo a cada minuto; última execução observada com estado `succeeded`.
- Edge Function `process-chat-attachment-deletions-cron` observada com respostas HTTP 200 nos logs; isto confirma invocação, não uma eliminação real de Storage, porque não havia fila de trabalho.
- Edge Functions do worker já estão publicadas; não voltar a publicar sem alteração de código.

### Migrations ainda ausentes do ledger remoto

As três migrations de frete abaixo ainda não estão aplicadas:

1. `20261215160000_hide_freight_qr_token_from_table_reads.sql`
2. `20261215170000_add_supplier_handover_evidence_and_location_batch.sql`
3. `20261215180000_harden_freight_status_transition.sql`

Dependências de schema verificadas: colunas concedidas da tabela `freight_loads` presentes; coluna `qr_token` presente; tabelas de eventos e histórico GPS presentes; extensões `pg_cron` e `pg_net` presentes.

A primeira migration foi tornada auto-suficiente no replay ao garantir `driver_pickup_confirmed_at` antes dos grants. A migration de handover revoga também a RPC legada timestamp-only `confirm_freight_handover(uuid)`, que ainda existia em produção com lógica antiga. A revogação é intencional: o fluxo Web exige evidência do fornecedor e confirmação explícita do motorista; não deve aceitar uma confirmação de timestamp sem prova.

### Estado operacional que não pode ser corrigido por suposição

- Cargas: 16 `available`, 7 `accepted`, 1 `at_pickup`.
- A carga actualmente em `at_pickup` tem pré-compra não paga, motorista e fornecedor associados, sem timestamp de entrega ao fornecedor. Deve permanecer bloqueada; não criar evidência nem marcar pagamento artificialmente.
- Quatro veículos aguardam revisão administrativa.
- Três beneficiários bancários de payout aguardam revisão.
- `payment_intents` e `payment_allocations` sem registos; não há venda financeira E2E real que permita certificar reconciliação e payout.

### Defeitos de validação corrigidos nesta branch

- Garantida a coluna `driver_pickup_confirmed_at` antes da concessão de privilégios no replay.
- Fixture de frete alinhada com a coluna `delivered_at` usada pela função de transição.
- Teste de bloqueio de handover corrigido para capturar e validar o SQLSTATE `42501` produzido pelo trigger, em vez de capturar apenas `P0001`.
- Tipos TypeScript regenerados a partir do schema remoto actual, incluindo `supplier_id` em `freight_loads`.
- Array de caminhos de fotografias tipado explicitamente como `string[]`.

### Auditoria de segurança Supabase

No instante da consulta, não havia findings de severidade crítica. O Security Advisor ainda reportava avisos que não devem ser resolvidos com revogações em massa:

- 36 tabelas com RLS activo sem policies próprias; incluem tabelas privadas/internas e requerem revisão de grants e caminhos de acesso via RPC/service role.
- 150 funções `SECURITY DEFINER` executáveis por `authenticated`; a maioria dos corpos inspeccionados verifica `auth.uid()` e/ou permissões. O aviso do linter não prova vulnerabilidade por si só; cada função de escrita/financeira deve continuar sujeita a revisão de autorização.
- Três funções executáveis por `anon`: leitura de documentos legais publicados, formulário público de contacto e validação de código de agente. São superfícies públicas deliberadas e precisam de limites/validação próprios.
- `pg_net` instalado no schema `public`.
- Protecção de palavras-passe comprometidas desactivada no Supabase Auth; requer alteração nas definições de Auth do projecto, não disponível por esta integração.

### Estado dos workflows

Os workflows para o HEAD actual devem ser considerados pendentes até a execução de CI, clean migration replay e teste de notificações de frete terminar com conclusão verde. Não inferir sucesso a partir de execuções anteriores.
