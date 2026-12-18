# Reconciliação do ledger de migrations — AgriLink

**Auditoria actualizada:** 2026-12-18  
**Projecto:** `oqcrfqtlfqwrxxmsjpaf` (São Paulo, PostgreSQL 17.6.1)  
**Repositório:** `TheRuralTeam/agrilinks`  
**Branch:** `main`

## Objectivo e regra de segurança

Alinhar o histórico de migrations, os ficheiros versionados e o esquema real sem repetir SQL já aplicado, sem inventar entradas no ledger e sem alterar dados financeiros/operacionais.

Não executar migrations históricas apenas por diferença de timestamp. Não usar `migration repair` ou `db push` global para forçar igualdade numérica. Qualquer diferença real de esquema deve ser corrigida com migration nova, forward-only, com pré-condições e pós-verificações.

## Inventário confirmado

| Elemento | Quantidade |
|---|---:|
| Ficheiros SQL em `main/supabase/migrations` | 381 |
| Entradas no ledger remoto | 385 |
| Ficheiros associados por versão exacta ou nome canónico normalizado | 253 |
| Ficheiros sem associação directa | 128 |
| Entradas remotas sem associação directa | 132 |
| Entradas remotas antigas com nome vazio | 63 |

A normalização usada remove prefixos de timestamp de 14 dígitos também quando estes foram incorporados no campo `name` do ledger. Por isso, os números desta auditoria substituem a contagem preliminar de 150/154 registada na primeira versão deste documento.

**Estes 128/132 casos não são uma lista de migrations por aplicar.** Muitos são históricos, têm nomes/versões reescritos, foram substituídos por migrations forward-only ou estão registados apenas no ledger. A identidade por nome ou versão é apenas associação inicial; não comprova equivalência byte-a-byte do SQL.

## Divergência de origem identificada em 17/12

O ledger remoto contém 20 registos de migrations de 17/12 sem ficheiro de mesmo nome/versão na branch `main`:

- `20261217004101` — `restore_authenticated_p2p_order_helper_execute`
- `20261217004222` — `harden_order_rpc_paths_and_admin_tier_trigger_acl`
- `20261217004312` — `ensure_buyer_supplier_chat_on_all_order_acceptance_paths`
- `20261217004355` — `remove_duplicate_pre_order_freight_creation_trigger`
- `20261217004422` — `harden_chat_rpc_search_paths`
- `20261217010600` — `reconcile_legacy_unpaid_stock_reservations`
- `20261217010717` — `require_service_role_for_legacy_reservation_release`
- `20261217010902` — `reconcile_legacy_orphaned_stock_balance`
- `20261217011320` — `reconcile_removed_product_orphan_stock_balance`
- `20261217011842` — `reopen_ineligible_legacy_freight_assignments`
- `20261217012105` — `buyer_update_accepted_pre_order_destination`
- `20261217013326` — `p2p_single_secure_candidate_application`
- `20261217013335` — `p2p_application_payout_account_trigger_fix`
- `20261217013430` — `p2p_candidate_payout_requires_independently_reviewable_bank_transfer`
- `20261217013451` — `harden_p2p_application_document_delete_policy`
- `20261217013528` — `p2p_complete_application_records_candidate_consent`
- `20261217013543` — `revoke_legacy_incomplete_p2p_application_submission`
- `20261217013630` — `require_bank_institution_for_p2p_candidate_application`
- `20261217013707` — `require_explicit_consent_for_complete_p2p_application`
- `20261217015908` — `p2p_finance_catalogue_redotpay_and_buyer_note`

Estes 20 registos já constam do ledger de produção. Não devem ser reaplicados. A branch contém migrations posteriores de 17/12 e o ledger remoto contém associações directas para as restantes migrations recentes; ainda assim, o SQL original destes 20 registos não foi recuperado no repositório. A pesquisa do histórico Git pelos respectivos caminhos não encontrou versões arquivadas. A associação semântica exacta permanece por reconstruir a partir de evidência histórica/catálogo, não podendo ser inventada.

## Estado recente confirmado

As três migrations de gestão de veículos têm nomes canónicos correspondentes no ledger, apesar dos timestamps divergentes:

| Ficheiro em main | Versão no ledger | Nome no ledger |
|---|---|---|
| `20261217170000_align_driver_vehicle_admin_visibility.sql` | `20261217162712` | `align_driver_vehicle_admin_visibility` |
| `20261217173000_optimize_driver_vehicle_admin_rls.sql` | `20261217163219` | `optimize_driver_vehicle_admin_rls` |
| `20261217174500_grant_private_schema_usage_for_driver_vehicle_rls.sql` | `20261217183221` | `grant_private_schema_usage_for_driver_vehicle_rls` |

O catálogo confirma `private.can_manage_driver_compliance()`, as policies de `public.driver_vehicles` e os grants necessários. A tabela tinha cinco registos no momento da consulta.

## Auditoria do esquema e segurança

O projecto está `ACTIVE_HEALTHY`, PostgreSQL 17.6.1. O inventário de todos os schemas não-system identificou as tabelas de aplicação, Auth, Storage, Realtime, Cron, Vault e Security. Tabelas internas do Supabase (por exemplo, partições Realtime e tabelas de migrations) não devem ser tratadas como tabelas de negócio nem alteradas por esta reconciliação.

Na auditoria inicial, o Supabase assinalou RLS desactivado em quatro tabelas (situação corrigida nesta execução):

- `public.p2p_manual_bank_configuration`
- `private.marketplace_stock_reconciliation_audit`
- `private.marketplace_stock_balance_reconciliation_audit`
- `private.authorized_payment_receipt_reviews`

A verificação independente de privilégios confirmou que `anon` e `authenticated` não têm SELECT/INSERT/UPDATE/DELETE directos nessas quatro tabelas. A migration `20261218144710_enable_rls_on_privileged_internal_tables.sql` activou RLS nas quatro tabelas. A verificação pós-aplicação confirmou RLS activo e ausência de SELECT directo para `anon` e `authenticated`. Não foram criadas policies de cliente: as tabelas são backend-only e os grants existentes foram preservados.

Outros avisos do Supabase detectados nesta leitura:
- 5 funções SECURITY DEFINER executáveis por `anon`;
- 203 funções SECURITY DEFINER executáveis por `authenticated`;
- protecção contra passwords comprometidas desactivada;
- 145 policies com avaliação RLS não optimizada;
- 170 ocorrências de policies permissivas sobrepostas;
- 118 foreign keys sem índice;
- 78 índices assinalados como não utilizados.

Estes avisos precisam de triagem individual. Não são autorização para revogar EXECUTE em massa, alterar policies em lote ou remover índices sem análise de dependências e uso.

## Aplicações e alterações nesta execução

- Uma migration forward-only foi aplicada em produção: `20261218144710_enable_rls_on_privileged_internal_tables.sql`.
- O ledger passou de 384 para 385 entradas e contém `20261218144710 / enable_rls_on_privileged_internal_tables`.
- Nenhuma entrada histórica foi inserida, apagada ou reparada.
- Nenhum dado operacional/financeiro foi alterado.
- Nenhuma policy, grant ou função foi modificada; apenas RLS foi activado nas quatro tabelas internas indicadas.
- Nenhuma migration histórica foi reexecutada.

## Gates ainda necessários antes de declarar a base de dados totalmente sincronizada

1. Recuperar ou reconstruir com evidência as 20 migrations remotas de 17/12 ausentes do repositório.
2. Resolver semanticamente os restantes 128 ficheiros e 132 registos não associados; confirmar efeitos por catálogo, SQL histórico e commits.
3. Rever individualmente as 208 funções SECURITY DEFINER (cinco executáveis por `anon` e 203 por `authenticated`), preservando endpoints públicos intencionais e operações autenticadas legítimas. As quatro tabelas inicialmente sem RLS já foram corrigidas.
4. Confirmar backup gerido actual, export lógico completo com manifest/checksums, restore isolado, Storage binaries e configuração externa de Auth/provedores.
5. Só então aplicar migrations forward-only que corrijam diferenças reais e executar testes de contrato/runtime, advisors e verificações pós-aplicação.

**Estado global: `PARTIAL — NÃO CERTIFICADO COMO TOTALMENTE SINCRONIZADO`.**

A base de dados não pode ser declarada sem pendências com a evidência actualmente disponível. A produção tem 385 entradas de migration e o projecto está saudável, mas a origem de 20 migrations remotas recentes não está preservada na branch, há reconciliação semântica histórica pendente e os gates de backup/restore ainda não foram comprovados. Aplicar cegamente os ficheiros não associados seria inseguro e poderia duplicar operações já executadas.

## Evidência

- Ledger remoto consultado directamente em 2026-12-18.
- Árvore Git recursiva da branch `main`, consultada em 2026-12-18.
- Histórico Git consultado para os caminhos das 20 migrations remotas sem ficheiro correspondente.
- Catálogo PostgreSQL e privilégios directos consultados em produção.
- Issues/advisors Supabase consultados em 2026-12-18.


## Correcção aplicada em produção — 2026-12-18

Foi criada e aplicada a migration `20261218144710_enable_rls_on_privileged_internal_tables.sql` (versão efectiva registada pelo Supabase: `20261218144710`, nome `enable_rls_on_privileged_internal_tables`).

Tabelas protegidas:
- `public.p2p_manual_bank_configuration`
- `private.marketplace_stock_reconciliation_audit`
- `private.marketplace_stock_balance_reconciliation_audit`
- `private.authorized_payment_receipt_reviews`

A migration activou RLS sem criar policies de cliente, porque a inspecção do catálogo confirmou ausência de grants directos a `anon` e `authenticated`; estas tabelas são backend-only. Foi executada uma verificação transaccional que falha se RLS não ficar activo ou se surgir SELECT directo para esses dois papéis.

Verificação pós-aplicação em produção:
- RLS activo nas quatro tabelas.
- `anon` e `authenticated` sem SELECT directo nas quatro tabelas.
- `service_role` manteve SELECT nas três tabelas onde já tinha esse grant; `private.authorized_payment_receipt_reviews` continua sem grant directo a `service_role`, preservando o modelo de acesso por proprietário/backend.
- Ledger remoto: 385 entradas; a nova migration aparece como `20261218144710 / enable_rls_on_privileged_internal_tables`.
- Advisors de segurança: 48 tabelas com RLS activo e sem policies (44 antes desta alteração; as quatro novas ocorrências são intencionais para tabelas backend-only), cinco funções SECURITY DEFINER executáveis por `anon`, 203 executáveis por `authenticated`, uma extensão em `public` e protecção de passwords comprometidas desactivada.

A alteração foi commitada na `main` em `c363f28f0902a529ee8d2c9663f6d9bd6c389f0d`. CI e replay limpo estavam em execução no momento da actualização deste relatório; os resultados ainda não estavam disponíveis.

**Estado global continua parcial.** Esta correcção não resolve a recuperação das 20 migrations remotas sem ficheiro, a reconciliação histórica semântica, a revisão individual das 208 funções SECURITY DEFINER, os avisos de performance nem os gates de backup/restore/Storage. Não foram feitas revogações em massa, alterações de funções ou alterações aos dados de negócio.


## Actualização de execução — replay limpo e segunda migration (2026-12-18 14:55 UTC)

O estado desta secção substitui qualquer indicação anterior de que o replay ainda estava em execução:

- Commit validado: `d13ca2bc2ac151fb322b50af80901befc474bfae`.
- Workflow **Supabase clean migration replay**: `success`. Todas as migrations foram aplicadas numa base vazia; os controlos de contrato incluídos no workflow também passaram.
- Workflow **CI** no mesmo commit: `success`.
- Workflow **CodeQL / Push on main** no mesmo commit: `success`.
- Inventário actual da branch `main`: **382 ficheiros SQL** em `supabase/migrations`.
- Migration `20261218150000_reconstruct_private_stock_audit_tables.sql` aplicada em produção com sucesso. O Supabase registou-a como versão `20261218145447`, nome `reconstruct_private_stock_audit_tables`.
- Ledger remoto após aplicação: **386 entradas**, última versão `20261218145447`.

A segunda migration reconstrói, de forma idempotente, as tabelas `private.marketplace_stock_reconciliation_audit` e `private.marketplace_stock_balance_reconciliation_audit`, preservando as relações existentes em produção através de `IF NOT EXISTS`. A verificação posterior confirmou ambas as tabelas presentes, RLS activo e ausência de SELECT directo para `anon` e `authenticated`. A mesma verificação confirmou estes controlos também em `public.p2p_manual_bank_configuration` e `private.authorized_payment_receipt_reviews`. Não foram alterados registos de negócio.

**Limite importante:** o sucesso do replay demonstra que os 382 ficheiros versionados conseguem reconstruir uma base vazia e passar os contratos automatizados existentes. Não prova que cada um dos 386 registos do ledger remoto tenha SQL histórico correspondente preservado, nem que todos os fluxos reais de produção tenham sido testados ponta a ponta.

Os advisors continuam a sinalizar 48 tabelas com RLS sem policies (incluindo tabelas privadas/backend-only), cinco funções SECURITY DEFINER executáveis por `anon`, 203 por `authenticated`, e avisos de performance/policies. Estes itens exigem classificação por tabela/função e validação dos contratos de acesso; não foram feitas revogações ou alterações em lote. Os gates de backup lógico, checksums, restore isolado, binários de Storage e configuração externa de Auth continuam sem evidência suficiente nesta execução.

**Estado global actualizado: `PARTIAL — REPLAY LIMPO E CI APROVADOS; PRODUÇÃO COM 386 MIGRATIONS; RECONCILIAÇÃO HISTÓRICA, ADVISORS E BACKUP/RESTORE AINDA PENDENTES`.**


## Auditoria aprofundada de bloqueios — 18-12-2026 (15:xx UTC)

Esta secção corrige a contagem simplificada anterior de migrations históricas em falta. A comparação foi refeita a partir do ledger de produção e da árvore completa da branch `main`, usando primeiro a versão exacta e depois o nome exacto da migration:

| Verificação | Resultado |
|---|---:|
| Ficheiros SQL locais | 382 |
| Entradas no ledger de produção | 386 |
| Correspondências exactas por versão | 158 |
| Correspondências por nome, com timestamp diferente | 74 |
| Entradas remotas sem nome | 63 |
| Entradas remotas cujo campo name é UUID | 6 |
| Entradas remotas sem ficheiro local identificável por versão ou nome | 154 |
| Destas, entradas com nome não encontrado localmente | 91 |

As 154 entradas sem correspondência identificável **não significam automaticamente 154 migrations que devem ser reaplicadas**. O ledger guarda apenas versões/nomes, não o SQL histórico. O repositório tem histórico de reconciliação anterior que documenta divergências reais de conteúdo e correspondências lexicais não confirmadas. Por isso, não é seguro gerar migrations vazias, renomear ficheiros, executar `migration repair` ou reaplicar DDL por tentativa. Para fechar este bloco é necessário recuperar os SQLs históricos exactos (por backup de repositório/artefacto anterior ou exportação controlada do histórico) e compará-los com o schema actual, função por função e objecto por objecto. Os 63 registos sem nome não podem ser identificados apenas pelo ledger actual.

### SECURITY DEFINER expostas a anon

As cinco funções assinaladas pelo advisor foram inspeccionadas individualmente:

- `get_current_legal_documents()`: devolve apenas versões publicadas e campos de leitura pública.
- `record_agrilink_ad_event(uuid,text,uuid)`: regista eventos de anúncios activos, valida tipo e deduplica.
- `record_product_share_event(uuid,text,uuid,uuid)`: valida produto público; conversão exige utilizador autenticado, pré-compra paga/aceite e atribuição.
- `submit_public_contact(text,text,text,text)`: valida entradas, aplica rate limit e grava contacto público.
- `validate_agent_code(text)`: valida formato e aplica rate limit.

Todas as cinco têm `SECURITY DEFINER` e `search_path = ''`; a exposição a `anon` é coerente com as rotas públicas que implementam. Não foi revogado EXECUTE porque isso quebraria funcionalidades públicas; não foi alterada a semântica. A presença de 203 funções acessíveis a `authenticated` continua a exigir auditoria por definição e autorização interna — o alerta do advisor, isoladamente, não prova que cada função seja vulnerável nem autoriza revogação em lote.

### Performance e Auth

- Os avisos de `auth_rls_initplan` (145) e `multiple_permissive_policies` (170) não foram corrigidos em massa: a optimização de cada policy deve preservar a expressão de autorização, o conjunto de roles e a semântica OR de policies permissivas. A alteração mecânica sem testes por perfil pode abrir ou fechar indevidamente dados.
- Os avisos de índices em foreign keys devem ser tratados com inventário exacto de colunas, índices existentes (incluindo índices compostos com prefixo compatível), volume e janela operacional. Não foram criados índices em lote em produção, pois DDL convencional pode bloquear escrita; a estratégia segura exige migrações concorrentes e validação pós-criação.
- O alerta de protecção contra palavras-passe comprometidas é uma configuração do Supabase Auth, não uma migration PostgreSQL. As ferramentas de gestão disponíveis nesta sessão não expõem uma operação de alteração desta configuração. Não foi possível alterá-la com segurança através de SQL.
- A extensão `pg_net` permanece no schema `public`; movê-la sem inspeccionar triggers, jobs e referências qualificadas pode quebrar webhooks e cron. Não foi movida.

### Backups e recuperação

As ferramentas ligadas nesta sessão permitem consultas SQL e migrations, mas não fornecem exportação binária de Storage, export lógico completo com checksum nem um ambiente de restauro isolado. Um `restore_project` actua sobre o projecto e não é um teste isolado seguro. Não foi iniciado qualquer restauro destrutivo. Para encerrar este gate é necessário produzir/exportar backups fora da base e executar o restauro num ambiente isolado com verificação de checksums e ficheiros Storage.

**Decisão desta auditoria:** não foram aplicadas alterações especulativas para silenciar advisors. A migration de stock e a activação RLS já aplicadas continuam válidas; os bloqueios restantes estão agora quantificados e classificados. Estado: `PARTIAL — histórico remoto sem SQL recuperável, revisão completa de RPCs/policies/índices, configuração Auth e backup/restore ainda exigem fontes/ambiente que não estão disponíveis nesta sessão`.


## Investigação adicional do histórico Git — 18-12-2026

Foi consultado o histórico completo disponível para `main/supabase/migrations` (16 páginas de histórico). O commit inicial do repositório é de **2025-11-06**. O ledger remoto começa em **2025-10-22**; por isso, as 11 entradas sem nome anteriores a 2025-11-06 antecedem a existência deste repositório e não podem ser recuperadas a partir do seu histórico Git. Não foram tratadas como migrations por aplicar.

A pesquisa também confirmou que o histórico Git conserva SQL de alguns ficheiros removidos/renomeados (por exemplo, a migration antiga de revisão de cartas), mas estes são versões históricas substituídas. Reintroduzi-los no conjunto activo criaria risco de duplicação e de replay divergente; não foram restaurados como migrations activas.

Para os 20 registos remotos de 17/12 listados acima, a pesquisa de commits e do histórico de migrations não recuperou os respectivos ficheiros SQL originais. A pesquisa por identificadores individuais também não encontrou commits correspondentes para a maioria; uma correspondência ampla encontrada para um identificador apontava para um commit agregador sem prova de que o SQL em falta estivesse presente. Estes 20 registos continuam, portanto, sem fonte histórica verificável em `main`. Não foi criada uma migration vazia nem foi alterado o ledger para os fazer desaparecer.

O ledger actual contém **386 entradas**; a primeira versão continua a ser `20251022110852` e as duas últimas são `20261218144710` e `20261218145447`. A branch `main` contém **382 ficheiros SQL** e o replay limpo dos 382 ficheiros já foi aprovado no commit `d13ca2bc2ac151fb322b50af80901befc474bfae`, juntamente com CI e CodeQL. Este replay valida a cadeia versionada actual, mas não substitui os SQL históricos ausentes nem prova equivalência byte-a-byte com cada entrada antiga do ledger.

### Estado actual dos checks Supabase

Consulta mais recente de `get_issues` (18-12-2026):

- **0 issues críticas**; checks de segurança, desempenho e saúde concluídos.
- Avisos de segurança: 5 funções `SECURITY DEFINER` executáveis por `anon`, 203 executáveis por `authenticated`, protecção de passwords comprometidas desactivada e uma extensão no schema `public`.
- Avisos de desempenho: 145 policies com avaliação RLS não optimizada e 170 ocorrências de policies permissivas sobrepostas.

As cinco funções expostas a `anon` já foram inspeccionadas individualmente e mantidas por implementarem endpoints públicos validados. As 203 funções autenticadas ainda precisam de classificação por função/contrato; não foi feita revogação em massa. A configuração de passwords comprometidas não é alterável por migration SQL e a conexão de gestão disponível não expõe uma operação para a activar. As policies de desempenho também não foram alteradas em lote, para evitar mudanças inadvertidas de autorização.

### Decisão e trabalho restante

A investigação Git não removeu o bloqueio da reconciliação histórica. A base de dados e a branch estão operacionais e o replay limpo está aprovado, mas **não é possível certificar equivalência histórica total** com os artefactos disponíveis. Para fechar esse último bloco é necessário obter uma fonte externa dos SQL históricos de 17/12 e dos artefactos anteriores à criação do repositório, ou aceitar formalmente que essas versões não serão reproduzidas e fazer uma reconciliação forward-only baseada numa comparação completa do schema e dos contratos actuais.

Não houve alteração de dados de negócio, execução de migrations adicionais, `migration repair`, revogação de permissões em massa, alteração da configuração Auth ou deployment Vercel nesta investigação.


## Correcção segura de policies duplicadas — 18-12-2026

Na auditoria de policies de `public.users`, foram encontrados dois pares com igualdade exacta de schema, tabela, roles, comando e predicado:

- INSERT: `Users can insert own row` e `Usuários podem inserir seus próprios dados`, ambos com `auth.uid() = id`.
- SELECT: `Users can read own data` e `Usuários podem ver seus próprios dados`, ambos com `auth.uid() = id`.

Foi criada a migration `20261218152250_remove_exact_duplicate_users_policies.sql` na `main` e aplicada em produção. Em cada par foi preservada a policy inglesa e removida apenas a policy portuguesa rigorosamente equivalente. As restantes policies de `public.users`, incluindo UPDATE, administração e suporte, foram preservadas.

Verificação pós-aplicação:
- O ledger remoto contém a versão `20261218152250` com o nome `remove_exact_duplicate_users_policies`.
- O ficheiro SQL com o mesmo timestamp e nome existe na `main`.
- As duas policies duplicadas já não aparecem no catálogo `pg_policies`; as policies canónicas continuam presentes.
- Os advisors passaram de 145 para **143** ocorrências de `Auth RLS Initialization Plan` e de 170 para **163** ocorrências de `Multiple Permissive Policies`.
- Não foram alteradas as condições de autorização efectivas dos dois casos tratados.

A contagem de redução dos advisors é global; não se atribui toda a redução exclusivamente a esta migration sem uma análise isolada de cada ocorrência. Os restantes avisos continuam a exigir revisão individual.

### Estado de validação

A aplicação da migration e a verificação directa do catálogo/ledger em produção foram concluídas. O replay limpo e CI para este novo commit ainda não têm execução confirmada nesta etapa; por isso, não são declarados aprovados para esta alteração específica.


## Snapshot após a migration de policies — 18-12-2026

Após adicionar a migration `20261218152250_remove_exact_duplicate_users_policies.sql`, o inventário esperado da `main` passa a **383 ficheiros SQL** e o ledger remoto contém **387 entradas**. A versão `20261218152250` tem correspondência exacta de nome e timestamp entre ficheiro e ledger. As contagens históricas de 382/386 nas secções anteriores referem-se ao snapshot anterior à nova migration.

A execução GitHub Actions associada ao commit `7da6c0e1099a8988ff2116b7d99f6a13061de545` está em curso nesta actualização: os testes SQL de integração isolados concluíram com sucesso; o job de build ainda está a executar validações TypeScript/testes/build; o replay limpo ainda está a iniciar o ambiente isolado e não concluiu o replay integral. Não declarar CI nem clean replay aprovados para esta nova migration até os respectivos jobs terminarem com sucesso.


## Actualização final — 18-12-2026 (15:xx UTC)

Esta secção substitui os snapshots anteriores de 383/387 e 382/386. A comparação foi refeita depois das duas migrations mais recentes, normalizando também o prefixo timestamp quando este aparece dentro do campo `name` do ledger.

### Estado confirmado

| Elemento | Resultado |
|---|---:|
| Ficheiros SQL em `main/supabase/migrations` | 385 |
| Entradas no ledger remoto | 389 |
| Entradas associadas por versão exacta ou nome normalizado | 257 |
| Ficheiros locais sem associação directa | 128 |
| Entradas remotas sem associação directa | 132 |
| Entradas remotas com nome vazio | 63 |
| Entradas remotas cujo nome é UUID | 6 |

As 132 entradas remotas sem associação directa não devem ser reaplicadas por tentativa. A diferença histórica continua a exigir recuperação de SQL antigo ou reconciliação forward-only com comparação do catálogo; não foi ocultada nem removida do ledger.

### Duas migrations adicionais aplicadas e versionadas

1. `20261218152706_validate_existing_bank_and_user_type_constraints.sql`
   - Antes da validação, a consulta de dados confirmou zero linhas incompatíveis em ambas as tabelas.
   - `payment_authorized_recipients_bank_name_length` e `users_user_type_check` ficaram com `convalidated = true`.
2. `20261218152808_remove_redundant_payment_select_policies.sql`
   - Removida `payment_allocations_select_own`, já coberta por `Payment participants can read allocations`.
   - Removida `payment_intents_select_own`, duplicada semanticamente por `Users can view their payment intents`.
   - As policies de administração e as condições de acesso remanescentes foram preservadas.

Ambas foram aplicadas em produção, e as versões/nome exactos constam no ledger remoto. Os ficheiros com os mesmos nomes e timestamps estão na branch `main`.

### Validação de produção e automação

- Projecto Supabase: `ACTIVE_HEALTHY`, PostgreSQL 17.6.1.
- Ledger remoto: 389 entradas; últimas versões: `20261218152250`, `20261218152706`, `20261218152808`.
- CI no commit `768c4465c3eac8efe795ca689fec2c38eb1747a9`: **success**.
- Replay Supabase desde uma base vazia no mesmo commit: **success**.
- O replay aplicou todas as migrations e passou os contratos de aprovação administrativa, P2P, comprovativos, consentimento, histórico financeiro, exclusão de histórico, propostas de frete, snapshot comercial, reserva de stock, GPS, reconciliação, custódia e agendamento de motoristas.

Verificações adicionais directas em produção:
- 0 tabelas do schema `public` sem RLS.
- 0 pares de policies RLS exactamente duplicadas.
- 0 constraints não validadas.
- 0 índices inválidos/não prontos.
- 0 triggers de utilizador desactivados.

### Avisos Supabase ainda abertos

A leitura mais recente dos advisors reportou:
- 5 funções SECURITY DEFINER executáveis por `anon`;
- 203 funções SECURITY DEFINER executáveis por `authenticated`;
- protecção de passwords comprometidas desactivada;
- 141 ocorrências de Auth RLS Initialization Plan;
- 162 ocorrências de Multiple Permissive Policies;
- uma extensão no schema `public`.

Os avisos de RLS/permissões exigem análise individual das expressões e dos contratos de acesso; não são motivo para revogar EXECUTE ou substituir policies em massa. As cinco funções públicas já foram analisadas em secção anterior e são endpoints públicos intencionais. A configuração de passwords comprometidas é uma definição de Supabase Auth e não pode ser alterada por migration SQL; a conexão de gestão disponível não expõe uma operação para a activar. A extensão `pg_net` não foi movida sem análise de dependências.

### Conclusão actualizada

**Estado: `CI PASSOU; REPLAY LIMPO PASSOU; PRODUÇÃO VALIDADA NOS CHECKS CATALOGRÁFICOS INDICADOS; RECONCILIAÇÃO HISTÓRICA E ADVISORS AINDA PARCIAIS`.**

A base actual e os ficheiros activos da `main` conseguem reconstruir uma base vazia e passar os testes de contrato existentes. Isso não demonstra equivalência byte-a-byte com os 132 registos remotos ainda sem associação directa, nem certifica os fluxos externos de Auth, Storage binaries, backup/restore ou todas as operações reais de utilizadores. Não houve alteração de dados de negócio, reparação artificial do ledger, revogação em massa de permissões ou deployment Vercel nesta execução.


## Actualização de fecho — 18-12-2026, 15:43 UTC

Esta secção é a referência mais recente e substitui todos os snapshots anteriores desta auditoria.

### CI e replay

- Commit validado na `main`: `a61eb62497eac12fb8d81d76f1456fc3d0b3505f`.
- CI `50328943723`: **success** — testes SQL de integração, verificações de Edge Functions, VAPID, Vault, dados bancários, QR de frete, custódia/GPS, lint, TypeScript, testes e build de produção.
- Replay limpo `50328943661`: **success** — stack isolada iniciada, todas as migrações aplicadas numa base vazia e todos os contratos de aprovação, P2P, comprovativos, veículos, histórico, pagamentos, fretes, stock, GPS, custódia e agendamento passaram.
- Projecto Supabase: `ACTIVE_HEALTHY`; PostgreSQL `17.6.1.005`.

### Migrations recentes aplicadas em produção e alinhadas com main

| Versão do ledger | Ficheiro em main | Alteração |
|---|---|---|
| `20261218153701` | `20261218153701_optimize_auth_uid_rls_policy_initplans.sql` | Optimização de 140 policies públicas: `auth.uid()` passa a ser avaliado como subconsulta escalar. |
| `20261218153734` | `20261218153734_optimize_realtime_presence_policy.sql` | Optimização da policy de presença do chat em `realtime.messages`. |
| `20261218153909` | `20261218153909_remove_redundant_public_read_admin_policies.sql` | Remoção de quatro policies administrativas SELECT já integralmente cobertas por SELECT público com predicado `true`. |

As três migrations foram aplicadas em produção. Os nomes dos ficheiros foram alinhados com as versões efectivamente atribuídas pelo ledger. A limpeza das quatro policies públicas não alterou a autorização efectiva: as policies públicas de leitura foram mantidas; as policies de escrita e as restantes regras permaneceram intactas.

### Verificações directas de produção

| Verificação | Resultado |
|---|---:|
| Tabelas em `public` sem RLS | 0 |
| Policies RLS exactamente duplicadas | 0 |
| Constraints não validadas | 0 |
| Índices inválidos/não prontos | 0 |
| Triggers de utilizador desactivados | 0 |
| Policies com `auth.uid()` sem optimização escalar em `public`/`realtime` | 0 |
| Findings críticos Supabase | 0 |
| Auth RLS Initialization Plan | 0 |

O aviso de Multiple Permissive Policies caiu de 162 para 134 após remover apenas as quatro policies comprovadamente redundantes. As 134 ocorrências restantes envolvem, em grande parte, regras distintas de acesso por proprietário, administrador, suporte, comprador, fornecedor ou motorista; não foram fundidas ou removidas em massa, pois isso poderia alterar a união de permissões RLS.

### Estado actual dos avisos

| Advisor | Findings | Tratamento |
|---|---:|---|
| Public SECURITY DEFINER executável por anon | 5 | Endpoints públicos intencionais já analisados; manter as protecções e limites existentes. |
| SECURITY DEFINER executável por authenticated | 203 | RPCs de aplicação; requerem revisão individual, não revogação em massa. |
| Leaked Password Protection desactivada | 1 | Configuração de Supabase Auth, não SQL. A integração disponível nesta execução não expõe a operação Management API para alterar Auth config. |
| Extension in public | 1 | `pg_net` está em `public` e declara `extrelocatable=false`; não pode ser movida com `ALTER EXTENSION SET SCHEMA`. |
| Multiple Permissive Policies | 134 | Sobreposições remanescentes analisadas como regras distintas; requerem revisão por contrato antes de qualquer consolidação. |
| Auth RLS Initialization Plan | 0 | Resolvido. |

Auditoria complementar: existem 346 funções SECURITY DEFINER no schema `public`; todas têm `search_path` explicitamente definido. As 97 funções com `search_path = public, pg_temp` não permitem CREATE no schema `public` a `anon` nem `authenticated`; as restantes usam `search_path = ''` ou `security, pg_temp`. Isto não substitui a revisão funcional individual dos 203 RPCs expostos a utilizadores autenticados.

### Reconciliação do histórico — snapshot actual

| Elemento | Quantidade |
|---|---:|
| Ficheiros SQL em `main/supabase/migrations` | 388 |
| Entradas remotas no ledger | 392 |
| Entradas remotas associadas por versão ou nome normalizado | 255 |
| Entradas remotas sem associação directa | 137 |
| Dessas, nome vazio | 63 |
| Dessas, nome UUID não associado | 2 |
| Dessas, nome legível sem ficheiro correspondente | 72 |
| Ficheiros locais sem associação directa | 128 |

A associação por nome não prova equivalência do conteúdo SQL: existem timestamps diferentes e nomes históricos reutilizados. Os 137 registos remotos sem associação directa não foram apagados nem recriados artificialmente. Os 128 ficheiros locais sem associação directa também não foram inseridos no ledger sem prova de que o respectivo efeito já está representado. A recuperação dos SQL originais ainda ausentes e a comparação semântica de todo o catálogo continuam pendentes.

### Estado de fecho

**CI: PASSOU. REPLAY LIMPO: PASSOU. PRODUÇÃO: SAUDÁVEL. CHECKS CATALOGRÁFICOS: ZERO NOS SEIS ITENS INDICADOS.**

Ainda não é tecnicamente correcto declarar “zero divergências absolutas”: o histórico do ledger continua parcialmente não associado, 134 avisos de sobreposição de policies permanecem, há 208 alertas de SECURITY DEFINER (5 anon + 203 authenticated), a protecção de passwords comprometidas está desactivada e `pg_net` permanece numa extensão não relocatable no schema `public`. Estes pontos estão explicitamente registados; não foram escondidos por manipulação do advisor, do ledger ou das permissões.


## Actualização de preparação para encerramento — 18-12-2026, 17:04 (hora local)

O plano detalhado e os critérios de fecho foram registados em [SUPABASE_ZERO_BLOCKER_REMEDIATION_PLAN_2026-12-18.md](./SUPABASE_ZERO_BLOCKER_REMEDIATION_PLAN_2026-12-18.md).

### Baseline confirmada no HEAD `dbc822dd4061101811c25eee2f90d7dba4732ee2`

- CI `50330109070`: **success**.
- Replay limpo `50330109122`: **success**.
- Supabase `ACTIVE_HEALTHY`, PostgreSQL `17.6.1.005`.
- Advisor crítico: 0 findings; checks de security, performance e health completos.

### Contagens recalculadas

A listagem paginada do directório da `main` foi deduplicada por nome de ficheiro (a API devolveu a mesma listagem em cada página). Resultado: 389 ficheiros SQL únicos. O ledger remoto contém 393 entradas.

| Métrica | Valor |
|---|---:|
| Associação por versão exacta | 165 |
| Associação adicional por nome exacto | 74 |
| Entradas remotas sem associação directa | 154 |
| — nome vazio | 63 |
| — nome UUID | 2 |
| — nome legível sem ficheiro correspondente | 89 |
| Ficheiros locais sem associação directa | 150 |

Estes valores substituem snapshots anteriores. Associação nominal não prova equivalência do SQL; a comparação de conteúdo/efeitos continua obrigatória.

### Advisors e objectos internos

- Multiple permissive policies: 134 policies em 42 grupos (34 grupos `public`, 8 grupos `storage`), 92 policies acima de uma por grupo. São regras de autorização distintas e precisam de consolidação com equivalência lógica e testes por actor.
- SECURITY DEFINER: 203 funções executáveis por `authenticated`, 5 por `anon`; 346 funções SECURITY DEFINER em `public` no total, das quais 81 ligadas a triggers.
- Triagem adicional: 13 funções authenticated sem marcador directo óbvio de `auth.uid()`/guard foram inspeccionadas; as definições incluem wrappers/delegações, leituras limitadas e fail-closed. Isto não substitui testes funcionais de cada contrato.
- Leaked Password Protection: 1 warning; endpoint Management API documentado, mas não existe acção de configuração Auth na integração disponível nesta sessão.
- `pg_net`: versão `0.19.5`, schema `public`, `extrelocatable=false`, 28 objectos dependentes registados; não mover/desinstalar sem procedimento suportado.
- Constraint `realtime.messages.messages_payload_exclusive`: única constraint `NOT VALID` encontrada, em tabela interna do Realtime; zero constraints não validadas em `public`.

### Alterações desta preparação

Foi criado o plano de remediação em `docs/ops/SUPABASE_ZERO_BLOCKER_REMEDIATION_PLAN_2026-12-18.md`. Nenhuma alteração de schema foi aplicada nesta preparação. A última migration de produção continua a ser `20261218154506_remove_duplicate_public_avatar_storage_read_policy.sql`.

**Estado:** CI e replay aprovados; produção saudável; remediação dos avisos e reconciliação histórica ainda por executar. Não declarar zero absoluto enquanto os gates do plano não estiverem comprovados.


## Execução correctiva aplicada em produção — 18-12-2026 (actualização final)

Foram aplicadas em produção e versionadas na `main` as migrations forward-only abaixo:

- `20261218170000_harden_public_legal_documents_rpc_invoker.sql`: a função pública de leitura de documentos legais passou para SECURITY INVOKER. A tabela já concede SELECT a anon/authenticated e a policy RLS limita o resultado a documentos publicados. Verificação de catálogo: `prosecdef=false`, execução pública preservada.
- `20261218171000_consolidate_equivalent_role_rls_policies.sql`
- `20261218172000_consolidate_role_scoped_read_write_rls_policies.sql`
- `20261218173000_consolidate_authenticated_read_rls_policies.sql`
- `20261218174000_consolidate_public_role_rls_policies.sql`
- `20261218175000_consolidate_remaining_application_rls_policies.sql`
- `20261218180000_remove_fully_covered_freight_load_read_policy.sql`
- `20261218181000_consolidate_public_storage_read_and_profile_update_policies.sql`
- `20261218182000_consolidate_storage_object_policies.sql`
- `20261218183000_resolve_remaining_application_policy_overlaps.sql`
- `20261218184000_remove_final_application_rls_overlaps.sql`

As consolidações RLS combinam as expressões permissivas por OR. Nos grupos originalmente limitados a `authenticated`, o âmbito foi mantido; nos casos em que policies `public` e `authenticated` se sobrepunham, as condições autenticadas foram incorporadas na policy `public` apenas quando dependem de `auth.uid()` ou de verificadores de papel/admin que falham sem identidade autenticada. Policies `ALL` foram divididas em políticas por comando para preservar os limites de INSERT/SELECT/UPDATE/DELETE. As policies de Storage foram consolidadas por operação e âmbito, mantendo as condições de bucket, pasta, propriedade, participante, estado e revisão.

### Resultado verificado no catálogo/advisors

- Multiple permissive policies: **0 findings** no Supabase advisor.
- Grupos com mais de uma policy permissiva no mesmo escopo de papel/operação: **0**.
- Tabelas de `public` com RLS desactivado: **0**.
- O finding de SECURITY DEFINER executável por anon baixou de 5 para **4**.
- Os restantes warnings actuais de segurança são: 4 funções anon, 202 funções authenticated, leaked password protection desactivada e `pg_net` em `public`.
- Não foram revogados em massa os RPCs autenticados nem desactivadas funções públicas legítimas.

### Recontagem do ledger e da branch

No HEAD `b1ee8c9481885214a3df609b7748b29cebe9df4e`:

| Métrica | Valor |
|---|---:|
| Ficheiros SQL em main | 400 |
| Entradas no ledger remoto | 404 |
| Correspondências exactas por versão | 165 |
| Correspondências adicionais por nome exacto | 107 |
| Entradas remotas sem associação directa | 132 |
| Ficheiros locais sem associação directa | 128 |
| Registos remotos com nome vazio | 63 |
| Registos remotos com nome UUID | 6 |
| Registos remotos com nome legível sem ficheiro correspondente | 67 |

Os 132/128 continuam a ser diferenças de proveniência/identidade, não uma ordem para reaplicar SQL. O ledger não contém os corpos SQL históricos e há versões antigas com timestamps diferentes. Não foram inventados ficheiros vazios, não foi usado `migration repair`, e nenhuma entrada histórica foi apagada ou reescrita.

### CI e replay

No momento desta actualização, CI e clean replay do HEAD `b1ee8c9481885214a3df609b7748b29cebe9df4e` estavam em execução. A aprovação final desses workflows ainda não foi assumida nesta secção.

**Estado actualizado:** divergências de políticas permissivas eliminadas e migrations correctivas aplicadas em produção/main; reconciliação histórica ainda parcial; configuração Auth e avisos SECURITY DEFINER/pg_net ainda pendentes de remediação segura. Não declarar sincronização histórica absoluta até recuperar e comparar a proveniência dos 132/128 casos.


## Endurecimento dos endpoints públicos SECURITY DEFINER — 18-12-2026

Foi aplicada e versionada a migration `20261218185000_move_public_definer_endpoints_to_private_wrappers.sql`.

As implementações privilegiadas de:
- `record_agrilink_ad_event(uuid,text,uuid)`
- `record_product_share_event(uuid,text,uuid,uuid)`
- `submit_public_contact(text,text,text,text)`
- `validate_agent_code(text)`

foram movidas para o schema não exposto `private`. Os nomes RPC públicos, argumentos, defaults e tipos de retorno foram preservados por wrappers `SECURITY INVOKER`. O uso do schema privado foi concedido a `anon` apenas para a chamada indirecta; os quatro corpos privados mantêm os seus grants explícitos e continuam fora dos schemas expostos pela API.

Verificações em produção:
- Os quatro wrappers públicos têm `prosecdef=false`.
- Os quatro continuam executáveis por `anon` e `authenticated`.
- O teste como papel `anon` executou os quatro endpoints com entradas inválidas; os três endpoints de escrita rejeitaram as entradas com o SQLSTATE esperado e a validação de código devolveu `false`. A transacção terminou em ROLLBACK, sem persistência de dados.
- Advisor `anon_security_definer_function_executable`: **0 findings**.
- Advisor `authenticated_security_definer_function_executable`: **198 findings**, abaixo dos 202 anteriores.
- Multiple permissive policies: **0 findings**.
- Tabelas de `public` com RLS desactivado: **0**.

Warnings de segurança ainda presentes:
- 198 funções SECURITY DEFINER executáveis por `authenticated`; continuam a exigir revisão individual e não serão convertidas em lote sem preservação de contratos, dependências e testes.
- Leaked Password Protection desactivada (configuração Auth externa ao conjunto de acções Supabase disponível nesta sessão).
- `pg_net` na schema `public`; extensão não relocatable e com dependências registadas, sem alteração destrutiva.

No HEAD `4c34c788e305533fcead12ca53eedf37b61222f6`, a branch contém **401** ficheiros SQL e o ledger remoto **405** entradas. As associações históricas mantêm-se: 165 por versão exacta, 107 por nome exacto, 132 entradas remotas e 128 ficheiros locais sem associação directa. O novo registo de 18:50 está presente em ambos os lados por nome canónico.

CI e replay limpo deste commit estavam em execução no momento desta actualização; a validação final do replay ainda não foi assumida.

## Reconciliação adicional e replay limpo — 18-12-2026

### Correcções adicionais aplicadas

- `20261218163530_consolidate_last_two_permissive_rls_overlaps.sql`: a alteração da policy de `freight_loads` passou a verificar a existência da policy antes de a alterar. Isto evita depender de uma policy que só é criada por uma migration posterior na sequência limpa.
- `20261218164222_remove_redundant_profile_storage_policies.sql`: removidas as três policies de avatar já cobertas pelas policies consolidadas de `storage.objects`; os `DROP POLICY` passaram a ser idempotentes.
- `20261218175500_consolidate_freight_load_read_policy_after_creation.sql`: a expressão de leitura das cargas é aplicada depois da criação da policy em `20261218175000`, mantendo a visibilidade das cargas abertas e os predicados de participante/admin.
- `20261218183000_resolve_remaining_application_policy_overlaps.sql`: as policies administrativas do módulo Green Point são agora aplicadas apenas quando as tabelas opcionais existem. A sequência histórica limpa não cria `green_points`/`green_point_products`; produção mantém as tabelas, dados e policies já existentes.

### Verificação actual em produção

- Grupos com múltiplas policies permissivas no mesmo escopo: **0**.
- Tabelas em `public` com RLS desactivado: **0** (112 tabelas com RLS activo).
- SECURITY DEFINER executáveis por `anon`: **0**.
- SECURITY DEFINER executáveis por `authenticated`: **200**. A auditoria de catálogo confirmou `search_path` fixo nas 200 funções. O finding continua a ser tratado como inventário de RPCs privilegiadas; não se revogam permissões em massa nem se convertem funções de negócio sem verificar os contratos.
- Os três avisos de segurança restantes são: leaked password protection desactivada, 200 SECURITY DEFINER para `authenticated` e `pg_net` no schema `public`.

As policies do Storage foram novamente verificadas depois da remoção das policies redundantes: **0 grupos sobrepostos**. As policies de leitura pública de avatars e as verificações de propriedade para upload/delete permanecem nas policies consolidadas.

### Proveniência e contagens actuais

No HEAD `6959e0833810669e02d4f448a1fcb0c77c7fe2dc`:

| Métrica | Valor |
|---|---:|
| Ficheiros SQL locais | 403 |
| Entradas no ledger remoto | 408 |
| Correspondências por versão | 167 |
| Correspondências por nome normalizado | 270 |
| Entradas remotas sem associação directa | 132 |
| Ficheiros locais sem associação directa | 128 |

A normalização do nome remove apenas o prefixo timestamp e a extensão `.sql`; não altera o ledger. Os 132/128 casos continuam sem proveniência suficiente para uma reconciliação destrutiva ou uma associação segura. Não foi executado `migration repair`, não foram criados no-op files e não foram apagados registos históricos.

### Estado do replay

O replay do HEAD `415a19ff9adaebd5364fc5af9069275ec6b6b46f` ultrapassou a falha de ordenação da policy de `freight_loads`, mas parou em `20261218183000` porque a sequência limpa não contém as tabelas opcionais Green Point. A migration foi corrigida condicionalmente no HEAD `6959e0833810669e02d4f448a1fcb0c77c7fe2dc`. A nova execução de clean replay e CI ainda precisa de ser confirmada; não se declara replay aprovado nesta actualização.

### Bloqueios externos/estruturais ainda não resolvidos

- Leaked Password Protection deve ser activada em Supabase Dashboard → Authentication → Password Security.
- `pg_net` não é relocatable e tem dependências; não remover nem recriar com CASCADE.
- As 200 funções SECURITY DEFINER autenticadas exigem revisão função a função; não há base segura para revogação global.
- A proveniência dos 132/128 casos exige recuperar SQL original ou evidência histórica equivalente.


## Actualização de auditoria — replay aprovado e catálogo de produção (18-12-2026)

Esta secção é o snapshot mais recente desta execução; os números históricos acima são preservados como registos de auditorias anteriores, não como valores actuais.

### Estado de main, replay e ledger

- HEAD verificado antes da instrumentação de paridade: `0d1bb06af31d4347f173764c4317a99830d22635`.
- Clean migration replay `50355220665`: `completed / success`.
- CI `50355220702`: `completed / success`.
- Ficheiros SQL na árvore actual de `main`: **405**.
- Entradas actuais no ledger de produção: **409**.
- Correspondências por versão exacta: **168**.
- Correspondências por nome normalizado: **272**.
- Correspondências pela união (versão OU nome): **277**.
- Entradas remotas sem associação directa: **132** — 63 sem nome, 2 com UUID no campo name e 67 com nome legível sem ficheiro correspondente.
- Ficheiros locais sem associação directa: **128**.
- Entre as 63 entradas remotas sem nome, 41 têm um ficheiro local a até cinco segundos de distância; 36 têm um único candidato e 5 têm candidatos ambíguos. **Proximidade temporal não é prova de identidade** e nenhuma destas entradas foi associada automaticamente.

A pesquisa de histórico Git pelos caminhos de três migrations representativas sem ficheiro (`api_rate_limits`, `freight_load_location_history`, `integrate_p2p_payment_lifecycle_20261008`) não encontrou commits para esses caminhos. Não foram recuperados corpos SQL históricos adicionais nesta etapa.

A branch não contém uma migration duplicada `20261218190000_revoke_anon_execute_from_public_security_definers.sql`. O ficheiro presente é `20261218174100_revoke_anon_execute_from_public_security_definers.sql`, alinhado com o registo remoto `20261218174100`. A árvore tem zero versões de migration repetidas; existe apenas o stem histórico `orders_baseline` em dois ficheiros diferentes, ambos idempotentes e preservados por fazerem parte da sequência de replay.

### Verificações directas do catálogo de produção

| Verificação | Resultado |
|---|---:|
| Tabelas públicas com RLS | 112 |
| Tabelas públicas sem RLS | 0 |
| Policies públicas | 163 |
| Grupos de policies duplicadas | 0 |
| Funções SECURITY DEFINER públicas executáveis por anon | 0 |
| Funções SECURITY DEFINER públicas sem search_path fixo | 0 |
| Constraints não validadas em public/private | 0 |
| Índices inválidos/não prontos em public/private | 0 |
| Nomes de triggers duplicados por tabela em public/private | 0 |
| Foreign keys sem índice B-tree correspondente em public/private | 130 (118 public, 12 private) |

Foram também inspeccionadas as 48 tabelas com RLS activo e sem policies que originam o finding informativo do advisor: 28 em `public`, 12 em `private` e 8 em `security`. A verificação de privilégios efectivos confirmou **zero privilégios de tabela para anon e authenticated em todas as 48**. Os acessos existentes são backend/service-role quando aplicável; não foram criadas policies de cliente para silenciar o advisor.

### Findings que continuam abertos

- 200 funções SECURITY DEFINER executáveis por `authenticated`: exigem revisão individual de autorização/contrato; não foram revogadas em massa.
- `pg_net` continua instalado em `public`; a extensão não é relocatable e não foi movida nem recriada.
- Leaked Password Protection continua desactivada; é uma configuração de Supabase Auth, não uma migration SQL.
- Os findings informativos de RLS sem policies correspondem às tabelas backend-only acima, sem grants efectivos para clientes.

### Próxima validação: fingerprint de schema

Foi acrescentado ao workflow `.github/workflows/supabase-clean-migration-replay.yml` um passo para calcular fingerprints determinísticos de relações, colunas, constraints, índices, policies, funções, triggers e views na base limpa. O objectivo é executar a mesma consulta read-only em produção e comparar as categorias, identificando diferenças reais de catálogo sem depender dos nomes/timestamps do ledger.

- Commit da instrumentação inicial: `432cc802b310f8ac1361e97b433ab3c99932f5b2`.
- Correcção da agregação de roles no SQL do fingerprint: `a5d6949eca11d02a5829e6d6a469506563f9f9d9`.
- Replay do commit `a5d6949`: em execução no momento desta actualização; o fingerprint da base limpa ainda não foi obtido.
- Fingerprint já recolhido em produção:
  - relations: 127 / `f2710e40e567763328f8620081983229`
  - columns: 1.437 / `c18fcd6090c71677cdd17650acd2a2d7`
  - constraints: 815 / `339440960a611cc5e60466b39286b1ba`
  - indexes: 380 / `ea51f7bd10fcf9140cc85610e8f8f134`
  - policies: 173 / `8c0a9c7189c167dbb567a2f80dc57dab`
  - functions: 394 / `226a3a28fa6e55f6c709054df43d0f67`
  - triggers: 137 / `9349636e765df2c8cacc92d168995cdc`
  - views: 3 / `0080eba8d27bd9ebe299b84405847a93`

Os fingerprints de produção são uma baseline, não uma declaração de paridade. A comparação só será concluída depois de o replay gerar os fingerprints da base vazia. Não foram aplicadas novas migrations de negócio, não foram alterados dados, não foi executado `migration repair`, não foram removidos registos do ledger e a Vercel não foi tocada.

**Estado global: replay limpo e CI anteriores aprovados; invariantes de catálogo de produção verificadas; reconciliação histórica 132/128 ainda parcial; comparação estrutural por fingerprint em execução.**


### Correcção da verificação de índices de foreign keys

A primeira consulta usada para esta linha não verificava correctamente o prefixo das colunas do índice. Foi substituída por uma verificação explícita de índices B-tree válidos/prontos, não parciais, cujo prefixo de colunas coincide com a ordem das colunas da foreign key.

Resultado corrigido:
- **130 foreign keys sem índice B-tree correspondente**: 118 em `public` e 12 em `private`.
- Isto é um finding de performance/manutenção, não uma falha de integridade referencial: as constraints continuam validadas e activas.
- Não foram criados índices automaticamente. A lista deve ser priorizada por volume, selectividade, carga de escrita e queries reais; a criação em produção deve usar migrations concorrentes quando suportadas e validação pós-criação.
