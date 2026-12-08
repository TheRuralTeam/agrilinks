# AgriLink — Dossiê unificado do replay limpo da base de dados

**Data:** 2026-12-07  
**Repositório:** `TheRuralTeam/agrilinks`  
**Branch de auditoria:** `audit/clean-replay-main-20261206`  
**PR de auditoria:** https://github.com/TheRuralTeam/agrilinks/pull/107  
**Commit auditado:** `38c4468517e604c65ac3d56bceea4194dff5c7da`  
**Estado:** BLOQUEADO — replay limpo não concluído.

> Este documento consolida o estado conhecido do replay, os bloqueios observados, as reconstruções QA e os critérios necessários para uma validação segura. Não constitui autorização para aplicar migrations na base Supabase de produção, integrar esta branch ou publicar a aplicação.

## 1. Resultado verificado mais recente

Workflow: [Supabase clean migration replay — run 47944919454 (#719)](https://github.com/TheRuralTeam/agrilinks/actions/runs/47944919454)  
Job: `Rebuild Supabase database from zero` (job ID `147067809178`).

| Etapa | Resultado |
|---|---|
| Checkout do commit auditado | Sucesso |
| Instalação Supabase CLI 3.5.0 | Sucesso |
| Verificação Docker | Sucesso |
| Arranque da stack local isolada | Sucesso |
| Aplicação das migrations | Falhou em `20261009112947_restrict_public_user_data_and_profile_writes.sql` |
| Verificação do ledger final | Ignorada |

Erro PostgreSQL:

```
ERROR: column "load_capacity_kg" of relation "users" does not exist
SQLSTATE 42703
At statement: 4
GRANT UPDATE (..., load_capacity_kg, ...)
ON TABLE public.users TO authenticated
```

A cadeia já ultrapassa o bloqueio anterior de `purge_expired_pre_order_trash()`, mas ainda não conclui o replay.

## 2. Diagnóstico específico da coluna em falta

Consultas estritamente read-only ao projecto Supabase de produção `oqcrfqtlfqwrxxmsjpaf` confirmaram:

- `public.users.load_capacity_kg` existe em produção.
- Tipo: `numeric`; nullable; sem default.
- A função `purge_expired_pre_order_trash()` existe em produção e a sua definição foi recuperada com `pg_get_functiondef()`.
- `driver_vehicles` e `driver_licenses` também existem em produção.
- O histórico remoto contém 243 migrations, da versão `20251022110852` até `20261205230617`.

A migração inicial versionada no repositório (`20250922091452_...`) cria `public.users` sem `load_capacity_kg`, apesar de migrations posteriores e do código dependerem da coluna. A migration `20260901045803_...` já a utiliza no trigger de criação de utilizadores; a migration `20261009112947_...` tenta conceder UPDATE sobre ela. Não foi localizada no histórico versionado do repositório uma migration que acrescente explicitamente a coluna.

### Correcção QA iniciada

No commit `913f76a4eabce64ce475ea92659500ff430b0c8d`, a baseline inicial de `public.users` na branch de auditoria foi reconstruída com `load_capacity_kg NUMERIC`, nullable e sem default, de acordo com o catálogo real de produção.

Esta alteração é exclusivamente para reconstrução do ambiente limpo. Não é uma migration forward, não foi aplicada à produção e não autoriza a promoção de baselines QA. O replay #720 foi automaticamente colocado em fila para testar o commit corrigido.

### Bloqueio anterior resolvido na reconstrução

A função `purge_expired_pre_order_trash()` foi restaurada na migration `20261006230818_admin_pre_order_15_day_trash.sql` com a definição recuperada do catálogo de produção. A função elimina apenas pré-compras expiradas na lixeira sem `payment_intents` associados e mantém EXECUTE restrito a `service_role`. A tentativa #719 passou por essa migration, pelo que este já não é o bloqueio actual.

**Conclusão actual:** o replay integral continua bloqueado até o run #720 e as execuções seguintes aplicarem todas as migrations desde uma base vazia e validarem o ledger final. Cada novo erro deve ser investigado contra o catálogo e histórico reais, sem criar stubs ou estruturas aproximadas para apenas avançar a execução.

## 3. Histórico consolidado de bloqueios do replay

Os seguintes problemas foram reportados e tratados durante as tentativas anteriores da branch de auditoria. Devem continuar na matriz de regressão; o facto de uma correcção ter sido adicionada à branch QA não certifica que a solução seja a migration histórica correcta.

| Área | Bloqueio identificado | Tratamento existente / validação pendente |
|---|---|---|
| Funções internas | `touch_updated_at()` ausente em `20261007075045_fechar_acesso_a_funcoes_internas.sql` | Foi adicionada uma defesa condicional QA com `to_regprocedure`; confirmar a origem e a necessidade real da função no schema final. |
| Tabelas internas | Tabelas ausentes em `20261007075450_fechar_tabelas_internas_para_clientes.sql` | Foram adicionadas verificações condicionais QA com `to_regclass`; confirmar se as tabelas devem ser criadas por migrations anteriores ou se a condição é intencional. |
| Identidade | `enforce_identity_for_market_action()` ausente | Foi adicionada migration baseline QA; validar definição, dependências, grants e ordem de criação. |
| Pagamentos | `payment_providers` ausente | Foi adicionada baseline QA; comparar estrutura, constraints, índices, RLS e dados de referência com a origem autoritativa. |
| Rate limiting | `consume_api_rate_limit(text,integer,integer)` ausente | Foi adicionada baseline QA; validar assinatura, semântica de limites, segurança e grants. |
| P2P | `p2p_beneficiary_applications` e outras estruturas P2P ausentes | Foi adicionada baseline QA para o schema P2P; comparar todos os campos, tipos, constraints, índices, policies e relações com a implementação original. |
| Lixeira de pré-pedidos | `purge_expired_pre_order_trash()` ausente no replay inicial | **Resolvido na branch QA**: definição recuperada do catálogo de produção em `20261006230818_admin_pre_order_15_day_trash.sql`; execução restrita a `service_role`. |

### Baselines QA presentes na branch de auditoria

- `20261007105000_identity_guard_qa_baseline.sql`
- `20261008105000_payment_providers_qa_baseline.sql`
- `20261008123000_api_rate_limit_qa_baseline.sql`
- `20261008130000_p2p_schema_qa_baseline.sql`

A branch também contém baselines catalogados de notificações, conversas e cargas de transporte. Estes ficheiros foram introduzidos para reconstrução de um ambiente vazio e diagnóstico de dependências.

**Risco importante:** baselines reconstruídos por aproximação não devem ser promovidos automaticamente para produção. Cada um precisa de reconciliação objecto a objecto com o schema real e com a origem histórica. Não se deve resolver o replay criando tabelas/funções mínimas só para satisfazer a próxima migration.

## 4. Escopo de reconciliação obrigatório

Antes de declarar o replay concluído, comparar o resultado reconstruído com a estrutura autoritativa de produção, sem alterar a produção:

- Tabelas, colunas, tipos, defaults, nullability e generated columns.
- Primary keys, foreign keys, unique/check/exclusion constraints.
- Índices, índices parciais e expressões.
- Funções: assinatura, argumentos, retorno, linguagem, volatility, SECURITY DEFINER/INVOKER, search_path, owner e grants.
- Triggers: função associada, evento, timing, condição e duplicação.
- Views e materialized views, incluindo comportamento de segurança/RLS.
- RLS: estado por tabela, policies, comandos, roles, USING e WITH CHECK.
- Grants e revokes para `PUBLIC`, `anon`, `authenticated` e `service_role`.
- Enums, domains, sequences, extensions e schemas.
- Storage buckets e policies, caso sejam geridos por migrations.
- Seeds e dados de referência que sejam parte necessária da instalação.
- Cron/jobs e rotinas externas, caso estejam representados no repositório.

A comparação deve distinguir claramente: objectos geridos por migrations, objectos geridos fora do repositório, dados operacionais e diferenças intencionais.

## 5. Critérios para considerar o replay verde

O replay só pode ser considerado aprovado quando todos os critérios seguintes forem demonstrados:

1. A stack Supabase local isolada arranca a partir de ambiente vazio.
2. Todas as migrations activas são aplicadas por ordem, sem skips, sem edição manual da base durante o teste e sem depender de estado pré-existente.
3. O ledger final contém todas as migrations esperadas, sem versões em falta, duplicadas ou divergentes.
4. Um segundo replay independente, também a partir de ambiente vazio, produz o mesmo resultado.
5. Os testes SQL de funções, triggers, RLS, permissões, constraints e fluxos críticos passam.
6. O schema reconstruído é reconciliado com o schema/ledger de produção; todas as diferenças ficam explicadas e aprovadas.
7. Os baselines QA são substituídos por definições autoritativas ou formalmente justificados e revistos; nenhum baseline aproximado é promovido por conveniência.
8. CI geral, testes específicos e replay completo ficam verdes no mesmo commit candidato.
9. A revisão de segurança confirma que não foram abertas permissões para fazer o replay passar.
10. Existe plano de rollout, recuperação e verificação compatível com o plano Supabase disponível. Na ausência de backup/PITR confirmado, não executar alterações destrutivas na produção.

## 6. Ordem de execução recomendada

1. **Congelar a referência:** registar commit, branch, workflow e logs; não misturar alterações da PR #108 com a reconstrução da PR #107.
2. **Resolver a primeira dependência:** localizar e restaurar correctamente `purge_expired_pre_order_trash()`.
3. **Reexecutar desde zero:** obter o próximo erro real, sem antecipar alterações especulativas.
4. **Repetir o ciclo:** para cada falha, identificar a migration consumidora, a origem do objecto, a ordem correcta e a segurança; corrigir uma causa de cada vez.
5. **Auditar baselines:** reconciliar notificações, conversas, cargas, identidade, pagamentos, rate limit e P2P com as definições autoritativas.
6. **Validar segurança e integridade:** RLS, policies, grants, funções privilegiadas, triggers, constraints e dados de referência.
7. **Repetir replay limpo duas vezes:** sempre em ambiente local/CI descartável.
8. **Validar o candidato Web:** executar CI geral e testes funcionais SQL relevantes no mesmo commit.
9. **Decisão de integração:** só depois da evidência completa, revisão do diff e aprovação explícita; não integrar a branch QA como se fosse uma migration de produção.

## 7. Relação com a correcção Web de motoristas

A PR #108 (`fix/driver-freight-dispatch-visibility-20261206`) é separada da PR #107:
- PR #108: https://github.com/TheRuralTeam/agrilinks/pull/108
- PR #107: https://github.com/TheRuralTeam/agrilinks/pull/107

A PR #108 tem alterações Web para visibilidade/paginação de cargas e elegibilidade de notificações de motoristas, além de uma migration que remove uma assinatura antiga e insegura de `submit_freight_quote`. O teste SQL específico de notificações e o CI geral foram reportados como aprovados no commit auditado anteriormente; isso não substitui o replay integral.

Manter os dois fluxos separados até haver uma base de migrations fiável. Não misturar baselines de auditoria da PR #107 com a correcção funcional da PR #108 sem revisão de dependências e validação no mesmo commit.

## 8. Segurança e limites operacionais

- Não executar `supabase db push`, `migration repair` ou SQL de escrita na base de produção como método de diagnóstico.
- Não usar dados financeiros reais, pagamentos reais, contas bancárias reais ou libertação de fundos nos testes.
- Não alterar o ledger de produção para o fazer coincidir com uma branch QA.
- Não fazer merge da PR #107: é uma branch de reconstrução/diagnóstico, não uma entrega de produção.
- Não fazer merge da PR #108 enquanto o replay relevante e os restantes critérios de prontidão não estiverem verdes.
- Manter o desenvolvimento Mobile em pausa; a prioridade acordada é concluir e validar a Web.
- Guardar logs, commits, resultados de testes e diferenças de schema como evidência auditável.

## 9. Estado consolidado

| Item | Estado |
|---|---|
| CI geral da PR #107 no commit auditado | Aprovado |
| Arranque da stack isolada | Inicia, mas a aplicação automática das migrations falha |
| Replay integral | **Bloqueado** |
| Bloqueio actual | Função `purge_expired_pre_order_trash()` inexistente no ponto de uso |
| Ledger final | Não verificado; etapa ignorada |
| Baselines QA | Existem; reconciliação autoritativa pendente |
| Equivalência com produção | Não certificada |
| PR #107 pronta para merge | **Não** |
| Produção autorizada para alterações de schema | **Não** |

**Próximo passo técnico único:** localizar a definição histórica e autoritativa de `purge_expired_pre_order_trash()`, confirmar a sua presença no schema/ledger de produção por leitura e corrigir a cadeia de migrations sem inventar uma implementação substituta.

 
## 10. Actualização — recuperação da função (2026-12-07)

### Verificação read-only em produção

Project ref: `oqcrfqtlfqwrxxmsjpaf`.

O catálogo PostgreSQL confirmou que `public.purge_expired_pre_order_trash()` existe em produção:
- Retorno: `integer`.
- `SECURITY DEFINER`: activo.
- `search_path`: `public, pg_temp`.
- Owner: `postgres`.
- EXECUTE para `anon`: não.
- EXECUTE para `authenticated`: não.
- EXECUTE para `service_role`: sim.

A definição recuperada com `pg_get_functiondef()` apaga de `public.pre_orders` apenas registos com `deleted_at IS NOT NULL`, `deleted_until <= now()` e sem qualquer linha associada em `public.payment_intents`. Devolve o número de linhas apagadas. A regra de produção preserva pedidos com qualquer payment intent associado, independentemente do status desse intent.

O ledger de produção contém a versão `20261006230818`, nome `admin_pre_order_15_day_trash`. A migration correspondente estava ausente da pasta activa da branch de replay.

### Correcção versionada na branch QA

Foi adicionada:
`supabase/migrations/20261006230818_admin_pre_order_15_day_trash.sql`

Commit: `1bda49a6fde4ef8da37d531240a19d22b646cf6f`.

A migration repõe a definição exacta obtida da produção e os grants observados. **Foi adicionada apenas à branch de auditoria; não foi aplicada na base de produção.**

### Próximas verificações obrigatórias

1. Reexecutar o replay limpo a partir de zero no commit acima.
2. Confirmar que a função é criada e que `20261008215000_restringir_purgador_lixeira_pedidos.sql` passa.
3. Testar com dados sintéticos: pedido expirado sem payment intent é removido; pedido com qualquer payment intent é preservado; pedido ainda dentro do prazo é preservado; o retorno corresponde ao número removido.
4. Confirmar novamente os privilégios: sem EXECUTE para `PUBLIC`, `anon` e `authenticated`; EXECUTE para `service_role`.
5. Registar e corrigir o próximo erro real do replay. Não declarar o replay concluído até duas reconstruções limpas independentes passarem e o ledger/schema serem reconciliados.

**Estado actualizado:** primeiro bloqueio diagnosticado e migration restaurada na branch. Replay integral ainda pendente. PR #107 continua não apta para merge.

 
### Execução após a recuperação

- Commit da migration restaurada: `1bda49a6fde4ef8da37d531240a19d22b646cf6f`.
- Commit mais recente da documentação: `f17727dc273cece17b593357e90770b5413ea342`.
- PR #107 head confirmado: `f17727dc273cece17b593357e90770b5413ea342`.
- Replay run #713: https://github.com/TheRuralTeam/agrilinks/actions/runs/47939074564
- CI run #2391: https://github.com/TheRuralTeam/agrilinks/actions/runs/47939074646

No último estado consultado, os dois workflows estavam em execução. No replay, checkout, instalação da CLI e verificação Docker passaram; a stack local isolada ainda estava a iniciar, pelo que a etapa de aplicar migrations e verificar o ledger ainda não tinha começado. Não existe ainda resultado verde para esta correcção.


## 11. Actualização de estado — 2026-12-08

### Resultado dos workflows após a recuperação da função

**Replay limpo — run #713**
- URL: https://github.com/TheRuralTeam/agrilinks/actions/runs/47939074564
- Job: `Rebuild Supabase database from zero` (ID `147047444242`).
- Resultado final: `cancelled`.
- A stack Supabase local terminou com estado `cancelled` no passo de arranque.
- O passo `Replay every migration against an empty database` foi ignorado.
- O passo `Verify migration ledger after replay` foi ignorado.
- Conclusão: não há evidência de replay integral aprovado. O cancelamento não demonstra que a migration restaurada falha nem que passa; a cadeia de migrations não chegou a ser validada.

**CI geral e integração SQL — run #2391**
- URL: https://github.com/TheRuralTeam/agrilinks/actions/runs/47939074646
- Job `build`: sucesso; auditoria npm, tipos Deno, lint, TypeScript, testes e build concluídos.
- Job `Marketplace SQL integration tests (isolated PostgreSQL fixtures)`: sucesso.
- Os testes isolados de handover do fornecedor, evidência de entrega, recibo do comprador, alocações de pagamento e gates de libertação passaram.
- Estes resultados não substituem o replay de todas as migrations.

### Estado actual das PRs

- PR #107 continua aberta e não deve ser integrada: é uma branch descartável de reconstrução/validação; os baselines QA continuam sujeitos a reconciliação.
- PR #108 continua aberta em rascunho. A descrição confirma que nenhuma alteração foi aplicada à produção. Não integrar antes da validação do replay e da revisão das migrations.
- Não foi executado merge, deploy ou alteração de schema de produção nesta actualização.

### Verificação do Supabase de produção

Consulta de estado e ledger efectuada em modo de leitura:
- Project ref: `oqcrfqtlfqwrxxmsjpaf`.
- Estado: `ACTIVE_HEALTHY`.
- PostgreSQL: 17.6.1.005.
- O ledger continua a conter `20261006230818_admin_pre_order_15_day_trash`.
- A migration restaurada na branch QA corresponde a uma versão já registada no ledger de produção; não deve ser reaplicada na produção.

### Decisão operacional

**Nenhuma migration foi aplicada em produção nesta operação.** Não foi executado `supabase db push`, `migration repair`, SQL de escrita, merge das PRs ou deploy.

Razões:
1. O replay integral #713 foi cancelado antes da aplicação das migrations.
2. Os baselines da PR #107 são artefactos de reconstrução QA, não uma sequência certificada para rollout.
3. A PR #108 permanece em draft e não foi integrada.
4. O ambiente Supabase Free não tem backup/PITR recuperável confirmado no contexto operacional actual; não há base para uma alteração de schema arriscada sem plano de recuperação verificado.

### Próxima acção exigida

Reexecutar o replay limpo num ambiente isolado e obter conclusão explícita `success`, incluindo a aplicação de todas as migrations e a verificação final do ledger. Depois, reconciliar os baselines com a produção e testar as alterações da PR #108 no mesmo commit candidato. Só então preparar uma entrega de produção com plano de rollback/recuperação e validação pós-deploy.

**Estado final em 2026-12-08:** CI geral e testes SQL isolados verdes; replay integral não concluído (cancelado); PR #107 não apta para merge; PR #108 draft; produção sem alterações nesta operação.


## 12. Actualização final — replay limpo aprovado (2026-12-08)

Esta secção substitui as conclusões de estado anteriores das secções 1, 9 e 11, que reflectiam tentativas ainda falhadas/canceladas.

### Evidência no mesmo commit

Commit validado: `0363fe88829fbe93b82ea17ee320247348258fcc`.

| Validação | Run | Resultado |
|---|---:|---|
| Supabase clean migration replay | [#873](https://github.com/TheRuralTeam/agrilinks/actions/runs/48033951308) | **success** |
| Supabase clean migration replay | [#874](https://github.com/TheRuralTeam/agrilinks/actions/runs/48033964077) | **success** |
| CI — build + marketplace SQL integration tests | [#2521](https://github.com/TheRuralTeam/agrilinks/actions/runs/48033951291) | **success** |
| CI — build + marketplace SQL integration tests | [#2522](https://github.com/TheRuralTeam/agrilinks/actions/runs/48033964526) | **success** |
| CodeQL | [run associado ao commit](https://github.com/TheRuralTeam/agrilinks/runs/147366125443) | **success** |

Os dois replays executaram o job `Rebuild Supabase database from zero` e terminaram com conclusão `success`. Os dois workflows de CI concluíram com sucesso tanto o build como os testes SQL de integração em fixtures PostgreSQL isoladas.

### Conclusão técnica actualizada

- **Clean replay:** aprovado duas vezes consecutivas no commit acima.
- **Build e testes SQL de integração:** aprovados duas vezes no mesmo commit.
- **Reconciliação integral entre schema reconstruído e produção:** ainda não certificada.
- **Upgrade/migrations em produção:** não executados nem autorizados por esta validação.
- **Fluxo financeiro/logístico E2E com perfis reais:** continua pendente.
- **Deploy Web:** não confirmado; o status Vercel do commit está em falha por limite diário de deployments (`api-deployments-free-per-day`, tentar novamente após 24 horas).

### Revisão de integração

A PR #107 continua em draft. A comparação com a `main` actual indica 61 commits à frente e 6 atrás; os seis commits da `main` são documentação/templates de contribuição introduzidos pela PR #110. O diff da PR #107 contém 40 ficheiros, incluindo baselines históricos de reconstrução, alterações de segurança/RLS, uma alteração Web de despacho de cargas e uma nova migration de notificações de motoristas.

Por esse motivo, o replay verde não é, isoladamente, autorização para integrar todo o diff. Antes do merge devem ser revistos os baselines legacy e as alterações funcionais incluídas, actualizada a branch face à `main`, e resolvido ou formalmente dispensado o status Vercel falhado. Não foi feito merge nesta actualização.

### Estado operacional

| Item | Estado |
|---|---|
| Duplo replay limpo | **Aprovado** |
| CI build + SQL integration | **Aprovado** |
| CodeQL | **Aprovado** |
| Schema diff produção vs reconstrução | Pendente |
| Branch sincronizada com main | Pendente (6 commits atrás) |
| Vercel status | Falhou por rate limit diário |
| PR #107 pronta para merge | **Não — revisão/sincronização pendentes** |
| Produção Supabase alterada | **Não** |
| Deploy de produção confirmado | **Não** |

**Próximo passo:** reconciliar as baselines com a origem autoritativa, sincronizar os seis commits de documentação da `main`, repetir CI/replay no novo SHA e só então decidir o merge. Não executar `db push`, migration repair ou libertação de fundos como parte deste processo.
