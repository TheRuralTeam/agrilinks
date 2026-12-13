# Plano de estabilização técnica do AgriLink — 2026-12-13

## Objetivo e limites

Estabilizar a aplicação Web antes de iniciar a evolução Mobile. O trabalho deve alinhar frontend, backend, schema PostgreSQL/Supabase, migrations, segurança e testes. Esta fase não autoriza alterações à base de produção, deploy, merge ou alteração de secrets.

## Estado de referência

- Repositório: `TheRuralTeam/agrilinks`.
- Branch de auditoria: `audit/marketplace-lifecycle-20261213`.
- PR #130: aberto, Draft, não merged.
- Commit auditado: `788e75a167d88b4a360f1b54516fb258cd846a5d`.
- Supabase remoto foi consultado anteriormente em modo read-only; a divergência do ledger e a RPC antiga de 5 argumentos permanecem P0.
- Vercel pode bloquear previews por limite diário do plano Free; isso é uma limitação externa, não um defeito de build.

## Evidência CI mais recente consultada

Execuções para o commit de referência:
- `49051164961` — Supabase clean migration replay: success.
- `49051165007` — Driver freight notification SQL: success.
- `49051164966` — CI: failure.
  - build: success.
  - Marketplace SQL integration tests: failure.
  - erro: `Expected pending licence assignment to be rejected`.
  - o teste executa `driver_load_notifications_fixture.sql`, depois `20261206120000_notify_drivers_using_registered_vehicle_capacity.sql`, e por fim `driver_load_notifications.test.sql`.
  - a fixture instala o modelo mínimo de notificações/RPC legada, mas não instala o trigger de validação de atribuição de motorista.
  - o trigger de validação está definido em `20261208130000_require_approved_driver_dispatch.sql`, função `private.enforce_approved_driver_freight_assignment()`, trigger `trg_enforce_approved_driver_freight_assignment`.
  - logo, o teste negativo de atribuição está a ser executado sem a proteção que pretende validar. A correção é compor a fixture com a migration de dispatch guard e confirmar os seus pré-requisitos no schema isolado; não remover nem relaxar a asserção.

## Bloqueios P0

1. **CI fixture incompleta:** incluir a migration `20261208130000_require_approved_driver_dispatch.sql` no cenário isolado antes dos testes de atribuição, adaptando a fixture apenas com as colunas/constraints necessárias e verificando que os casos positivos e negativos exercitam o trigger real.
2. **RPC de transporte legada:** o catálogo remoto mostrou a assinatura `submit_freight_quote(uuid,text,numeric,numeric,integer)` ainda executável por `authenticated`, sem os controlos completos da versão atual. Não certificar transporte nem aplicar correção remota até reconciliar o ledger e testar a remoção em clone isolado.
3. **Ledger de migrations:** há versões remotas com timestamps divergentes dos ficheiros Git. Comparar versão por versão, conteúdo aplicado, migrations sem ficheiro e ficheiros ausentes do ledger. Proibido executar push/reset/repair automático antes de plano aprovado.
4. **Preview Vercel:** respeitar o limite de deployments do plano; não criar deployments repetidos nem tentar contornar a quota.

## Plano de estabilização faseado

### Fase 0 — Congelar e estabelecer baseline
- Manter PRs independentes por domínio.
- Não fazer merge/deploy nem DDL/DML de produção.
- Fixar commits de referência e associar cada resultado CI ao SHA exato.
- Distinguir falha de código, falha de teste/fixture e limitação externa.

### Fase 1 — CI determinístico
- Corrigir a fixture de elegibilidade/atribuição de motorista para instalar o trigger real.
- Executar o teste isolado com aprovação, licença pendente, veículo pendente, seguro expirado, capacidade insuficiente e tentativa de reatribuição.
- Reexecutar integração SQL completa e replay limpo.
- Não alterar asserções para contornar erros.

### Fase 2 — Contrato frontend/backend
- Inventariar cada fluxo Web por página, hook, serviço, RPC, tabela, policy e Edge Function.
- Para cada mutação, documentar payload, validação, autorização, estados possíveis, erros e idempotência.
- Eliminar chamadas a RPCs legadas e dependências de escrita direta incompatíveis com RLS.
- Gerar/validar tipos Supabase contra o schema efetivo; não editar tipos manualmente para mascarar divergências.

### Fase 3 — Integridade e segurança da base de dados
- Inventariar todas as funções SECURITY DEFINER, search_path, grants, RLS, triggers e FKs críticas.
- Testar privilégios negativos para anon/authenticated/service_role e isolamento por participante.
- Corrigir eventos perdidos por alterações simultâneas e riscos de cascata no histórico através de migrations aditivas e compatíveis.
- Preservar os estados comercial, financeiro e logístico como dimensões independentes.

### Fase 4 — Reconciliação do schema remoto
- Produzir matriz: versão remota, ficheiro Git, hash/conteúdo, dependências, estado e divergência.
- Reproduzir o schema desde zero e comparar catálogo final.
- Preparar plano de reconciliação sem executar em produção.
- Só propor alteração remota após revisão e autorização explícita.

### Fase 5 — Validação funcional Web
- QA com contas separadas de comprador, fornecedor, motorista e admin.
- Testar pré-compra, aceitação, negociação, pagamento, reconciliação, recolha, GPS, evidência, recebimento, histórico e notificações.
- Testar concorrência, duplicados, cancelamento, retries, offline e permissões negativas.
- Manter a certificação E2E bloqueada até evidência integral.

### Fase 6 — Evolução do produto
- Só depois da estabilização, desenhar propostas concorrentes, transporte agrupado, paragens, recibos por encomenda e QR single-use.
- Introduzir modelo novo em paralelo, migrar dados com validação e retirar legado apenas após compatibilidade comprovada.
- Mobile fica fora do âmbito desta fase.

## Matriz de conclusão

| Gate | Critério |
|---|---|
| CI | Build, TypeScript, lint, testes gerais e integração SQL verdes no mesmo SHA |
| Replay | Reconstrução limpa e validação de catálogo final |
| Segurança | RLS/grants/RPCs negativas testadas |
| Migrations | Ledger remoto reconciliado sem alterações automáticas |
| Web E2E | Fluxo multiutilizador com provas comercial, financeira e logística |
| Produção | Autorização explícita e plano de rollback aprovado |

## Registo de alterações

- 2026-12-13: criado plano inicial com base na auditoria do PR #130 e nos logs CI consultados. Nenhuma alteração à produção.

## Primeira correção aplicada — fixture CI de atribuição de motorista

- 2026-12-13: o workflow `.github/workflows/ci.yml` foi atualizado no commit `b88edec01a455eb9ba484b2a1f61deb9270b7418` para executar `20261208130000_require_approved_driver_dispatch.sql` depois da migration de notificações e antes do teste SQL.
- A migration instala o trigger real `trg_enforce_approved_driver_freight_assignment`, que é o componente que rejeita atribuições com carta/veículo pendentes ou documentos expirados.
- O teste mantém as asserções negativas; não foi removida nem relaxada qualquer proteção.
- A execução CI deste novo commit ainda está pendente de resultado. A correção só será considerada validada depois dos logs do novo run.

## Segunda correção aplicada — isolamento dos roles na fixture de chat

- 2026-12-13: o CI da integração SQL falhou no passo `Test direct chat conversation unification`, antes de executar a migration/teste de chat, com `ERROR: role "anon" already exists`.
- Causa: PostgreSQL roles são objetos do cluster, não isolados por database. O job cria databases separados no mesmo serviço PostgreSQL; a fixture de driver já cria `anon` e `authenticated` no cluster, e a fixture de chat tentava criá-los novamente sem verificar existência.
- Correção aplicada em `supabase/tests/direct_chat_conversation_fixture.sql`, commit `fe4aacf59129144906c1b80f475b3a9b56e51de9`: criação condicional de `anon` e `authenticated` através de `pg_roles`, preservando os privilégios/asserções dos testes. Não se alterou a migration de produto nem se removeu qualquer teste.
- Evidência do mesmo SHA anterior: teste de driver passou, build passou e replay limpo passou. A integração SQL parou na fixture de chat; os passos seguintes foram ignorados. A nova fixture ainda precisa de execução CI no novo SHA para validação.
- Âmbito: alteração exclusiva de fixture de CI; nenhuma operação no Supabase remoto, dados financeiros/logísticos ou produção.

- Ajuste de revisão da própria fixture: a primeira gravação do bloco condicional ficou com delimitador dollar-quote incompleto. Foi corrigido imediatamente para o delimitador explícito `$roles# Plano de estabilização técnica do AgriLink — 2026-12-13

## Objetivo e limites

Estabilizar a aplicação Web antes de iniciar a evolução Mobile. O trabalho deve alinhar frontend, backend, schema PostgreSQL/Supabase, migrations, segurança e testes. Esta fase não autoriza alterações à base de produção, deploy, merge ou alteração de secrets.

## Estado de referência

- Repositório: `TheRuralTeam/agrilinks`.
- Branch de auditoria: `audit/marketplace-lifecycle-20261213`.
- PR #130: aberto, Draft, não merged.
- Commit auditado: `788e75a167d88b4a360f1b54516fb258cd846a5d`.
- Supabase remoto foi consultado anteriormente em modo read-only; a divergência do ledger e a RPC antiga de 5 argumentos permanecem P0.
- Vercel pode bloquear previews por limite diário do plano Free; isso é uma limitação externa, não um defeito de build.

## Evidência CI mais recente consultada

Execuções para o commit de referência:
- `49051164961` — Supabase clean migration replay: success.
- `49051165007` — Driver freight notification SQL: success.
- `49051164966` — CI: failure.
  - build: success.
  - Marketplace SQL integration tests: failure.
  - erro: `Expected pending licence assignment to be rejected`.
  - o teste executa `driver_load_notifications_fixture.sql`, depois `20261206120000_notify_drivers_using_registered_vehicle_capacity.sql`, e por fim `driver_load_notifications.test.sql`.
  - a fixture instala o modelo mínimo de notificações/RPC legada, mas não instala o trigger de validação de atribuição de motorista.
  - o trigger de validação está definido em `20261208130000_require_approved_driver_dispatch.sql`, função `private.enforce_approved_driver_freight_assignment()`, trigger `trg_enforce_approved_driver_freight_assignment`.
  - logo, o teste negativo de atribuição está a ser executado sem a proteção que pretende validar. A correção é compor a fixture com a migration de dispatch guard e confirmar os seus pré-requisitos no schema isolado; não remover nem relaxar a asserção.

## Bloqueios P0

1. **CI fixture incompleta:** incluir a migration `20261208130000_require_approved_driver_dispatch.sql` no cenário isolado antes dos testes de atribuição, adaptando a fixture apenas com as colunas/constraints necessárias e verificando que os casos positivos e negativos exercitam o trigger real.
2. **RPC de transporte legada:** o catálogo remoto mostrou a assinatura `submit_freight_quote(uuid,text,numeric,numeric,integer)` ainda executável por `authenticated`, sem os controlos completos da versão atual. Não certificar transporte nem aplicar correção remota até reconciliar o ledger e testar a remoção em clone isolado.
3. **Ledger de migrations:** há versões remotas com timestamps divergentes dos ficheiros Git. Comparar versão por versão, conteúdo aplicado, migrations sem ficheiro e ficheiros ausentes do ledger. Proibido executar push/reset/repair automático antes de plano aprovado.
4. **Preview Vercel:** respeitar o limite de deployments do plano; não criar deployments repetidos nem tentar contornar a quota.

## Plano de estabilização faseado

### Fase 0 — Congelar e estabelecer baseline
- Manter PRs independentes por domínio.
- Não fazer merge/deploy nem DDL/DML de produção.
- Fixar commits de referência e associar cada resultado CI ao SHA exato.
- Distinguir falha de código, falha de teste/fixture e limitação externa.

### Fase 1 — CI determinístico
- Corrigir a fixture de elegibilidade/atribuição de motorista para instalar o trigger real.
- Executar o teste isolado com aprovação, licença pendente, veículo pendente, seguro expirado, capacidade insuficiente e tentativa de reatribuição.
- Reexecutar integração SQL completa e replay limpo.
- Não alterar asserções para contornar erros.

### Fase 2 — Contrato frontend/backend
- Inventariar cada fluxo Web por página, hook, serviço, RPC, tabela, policy e Edge Function.
- Para cada mutação, documentar payload, validação, autorização, estados possíveis, erros e idempotência.
- Eliminar chamadas a RPCs legadas e dependências de escrita direta incompatíveis com RLS.
- Gerar/validar tipos Supabase contra o schema efetivo; não editar tipos manualmente para mascarar divergências.

### Fase 3 — Integridade e segurança da base de dados
- Inventariar todas as funções SECURITY DEFINER, search_path, grants, RLS, triggers e FKs críticas.
- Testar privilégios negativos para anon/authenticated/service_role e isolamento por participante.
- Corrigir eventos perdidos por alterações simultâneas e riscos de cascata no histórico através de migrations aditivas e compatíveis.
- Preservar os estados comercial, financeiro e logístico como dimensões independentes.

### Fase 4 — Reconciliação do schema remoto
- Produzir matriz: versão remota, ficheiro Git, hash/conteúdo, dependências, estado e divergência.
- Reproduzir o schema desde zero e comparar catálogo final.
- Preparar plano de reconciliação sem executar em produção.
- Só propor alteração remota após revisão e autorização explícita.

### Fase 5 — Validação funcional Web
- QA com contas separadas de comprador, fornecedor, motorista e admin.
- Testar pré-compra, aceitação, negociação, pagamento, reconciliação, recolha, GPS, evidência, recebimento, histórico e notificações.
- Testar concorrência, duplicados, cancelamento, retries, offline e permissões negativas.
- Manter a certificação E2E bloqueada até evidência integral.

### Fase 6 — Evolução do produto
- Só depois da estabilização, desenhar propostas concorrentes, transporte agrupado, paragens, recibos por encomenda e QR single-use.
- Introduzir modelo novo em paralelo, migrar dados com validação e retirar legado apenas após compatibilidade comprovada.
- Mobile fica fora do âmbito desta fase.

## Matriz de conclusão

| Gate | Critério |
|---|---|
| CI | Build, TypeScript, lint, testes gerais e integração SQL verdes no mesmo SHA |
| Replay | Reconstrução limpa e validação de catálogo final |
| Segurança | RLS/grants/RPCs negativas testadas |
| Migrations | Ledger remoto reconciliado sem alterações automáticas |
| Web E2E | Fluxo multiutilizador com provas comercial, financeira e logística |
| Produção | Autorização explícita e plano de rollback aprovado |

## Registo de alterações

- 2026-12-13: criado plano inicial com base na auditoria do PR #130 e nos logs CI consultados. Nenhuma alteração à produção.

## Primeira correção aplicada — fixture CI de atribuição de motorista

- 2026-12-13: o workflow `.github/workflows/ci.yml` foi atualizado no commit `b88edec01a455eb9ba484b2a1f61deb9270b7418` para executar `20261208130000_require_approved_driver_dispatch.sql` depois da migration de notificações e antes do teste SQL.
- A migration instala o trigger real `trg_enforce_approved_driver_freight_assignment`, que é o componente que rejeita atribuições com carta/veículo pendentes ou documentos expirados.
- O teste mantém as asserções negativas; não foi removida nem relaxada qualquer proteção.
- A execução CI deste novo commit ainda está pendente de resultado. A correção só será considerada validada depois dos logs do novo run.

## Segunda correção aplicada — isolamento dos roles na fixture de chat

- 2026-12-13: o CI da integração SQL falhou no passo `Test direct chat conversation unification`, antes de executar a migration/teste de chat, com `ERROR: role "anon" already exists`.
- Causa: PostgreSQL roles são objetos do cluster, não isolados por database. O job cria databases separados no mesmo serviço PostgreSQL; a fixture de driver já cria `anon` e `authenticated` no cluster, e a fixture de chat tentava criá-los novamente sem verificar existência.
- Correção aplicada em `supabase/tests/direct_chat_conversation_fixture.sql`, commit `fe4aacf59129144906c1b80f475b3a9b56e51de9`: criação condicional de `anon` e `authenticated` através de `pg_roles`, preservando os privilégios/asserções dos testes. Não se alterou a migration de produto nem se removeu qualquer teste.
- Evidência do mesmo SHA anterior: teste de driver passou, build passou e replay limpo passou. A integração SQL parou na fixture de chat; os passos seguintes foram ignorados. A nova fixture ainda precisa de execução CI no novo SHA para validação.
 no commit `ae952a8909a8fb0d629ca459172ac007949febea`; a validação CI deve usar este SHA ou posterior, não o commit intermédio.
