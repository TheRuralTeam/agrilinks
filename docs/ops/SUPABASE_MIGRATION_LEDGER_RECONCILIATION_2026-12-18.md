# Reconciliação do ledger de migrations — AgriLink

**Data da consulta:** 2026-12-18  
**Projecto:** `oqcrfqtlfqwrxxmsjpaf`  
**Repositório:** `TheRuralTeam/agrilinks`  
**Branch:** `main`  
**HEAD de referência:** `89fa07522f88bab3c02435871b0f3f0c6bb9ba9e`

## Objectivo

Registar a comparação directa entre os ficheiros SQL versionados em `supabase/migrations` e o ledger remoto de `supabase_migrations.schema_migrations`, sem reexecutar migrations, alterar dados ou reparar o ledger por aproximação.

## Inventário observado

| Elemento | Quantidade |
|---|---:|
| Ficheiros SQL em `main/supabase/migrations` | 380 |
| Entradas no ledger de produção | 384 |
| Ficheiros associados por versão exacta | 157 |
| Ficheiros associados pelo nome canónico (stem) | 221 |
| Ficheiros associados por versão **ou** nome | 230 |
| Ficheiros Git ainda sem associação directa | 150 |
| Entradas de produção ainda sem associação directa | 154 |

**Interpretação:** as contagens de 380 e 384 não significam quatro migrations em falta. A produção contém registos antigos com nome vazio, versões registadas em timestamps diferentes dos prefixos Git e migrations históricas cujo ficheiro actual já não existe com o mesmo nome. A associação por stem é uma pista forte de identidade, não uma prova criptográfica de que o SQL aplicado é byte-a-byte igual ao ficheiro actual.

## Confirmações recentes por identidade canónica

As três migrations de gestão de veículos estão registadas no ledger com versões remotas diferentes dos prefixos actuais, mas com nomes canónicos correspondentes:

| Ficheiro em main | Versão no ledger | Nome no ledger | Estado |
|---|---|---|---|
| `20261217170000_align_driver_vehicle_admin_visibility.sql` | `20261217162712` | `align_driver_vehicle_admin_visibility` | Associada por nome |
| `20261217173000_optimize_driver_vehicle_admin_rls.sql` | `20261217163219` | `optimize_driver_vehicle_admin_rls` | Associada por nome |
| `20261217174500_grant_private_schema_usage_for_driver_vehicle_rls.sql` | `20261217183221` | `grant_private_schema_usage_for_driver_vehicle_rls` | Associada por nome |

O catálogo remoto também foi consultado: a função `private.can_manage_driver_compliance()`, as políticas RLS de `public.driver_vehicles` e as permissões necessárias estão presentes. `authenticated` tem USAGE/EXECUTE; `anon` não tem USAGE no schema `private`. A tabela tinha cinco registos no momento da consulta. Não foi executado DDL/DML.

## Regra operacional adoptada

1. Nunca interpretar ausência de timestamp exacto como migration pendente.
2. Nunca executar novamente uma migration apenas porque o prefixo Git difere da versão remota.
3. Usar versão exacta e nome canónico como chaves de associação inicial.
4. Para associações restantes, comparar SQL histórico disponível, definições reais do catálogo (tabelas, colunas, constraints, índices, funções, triggers, policies e grants) e commits Git.
5. Quando o SQL histórico não estiver disponível ou a equivalência for ambígua, classificar como `unresolved`; não inventar uma correspondência.
6. Quando o estado remoto divergir do contrato actual, criar uma migration nova, forward-only, com pré-condições e pós-verificações. Não editar retroactivamente migrations aplicadas.
7. Não usar `supabase db push` global nem `migration repair` para forçar alinhamento numérico.

## Pendências de reconciliação semântica

- Os 150 ficheiros Git sem associação directa precisam de análise individual contra o catálogo e histórico Git.
- As 154 entradas remotas sem associação directa precisam de identificar a origem histórica e os objectos introduzidos.
- Os 63 registos remotos com nome vazio não podem ser associados por nome; a análise depende de timestamps, commits antigos e catálogo.
- Para os restantes registos nomeados, uma associação por nome não substitui a comparação de conteúdo quando o ficheiro foi alterado depois da aplicação.
- O relatório de preparação anterior continua válido quanto aos gates de backup/restore, Storage e testes runtime. Esta reconciliação documental não certifica backup recente, restore drill, recuperação de Storage nem equivalência integral do schema.

## Resultado e limite

**Resultado:** o mapeamento directo foi actualizado com 230 associações de ficheiros e entradas do ledger por versão ou nome. As três migrations mais recentes de veículos estão identificadas como já representadas em produção; não devem ser reaplicadas.

**Estado global:** `PARTIAL — SEMANTIC RECONCILIATION REQUIRED`.

Não foram aplicadas migrations, reparado o ledger, alterados dados, removidos registos, nem modificadas permissões em produção nesta tarefa. A próxima execução deve resolver os casos não associados e validar equivalência semântica antes de qualquer alteração remota.

## Evidência

- Ledger obtido directamente do projecto Supabase em 2026-12-18.
- Inventário de `supabase/migrations` obtido da branch `main` em 2026-12-18.
- Definição da função e políticas RLS consultadas via catálogo PostgreSQL.
- Grants do schema `private` consultados via `has_schema_privilege` e `has_function_privilege`.
