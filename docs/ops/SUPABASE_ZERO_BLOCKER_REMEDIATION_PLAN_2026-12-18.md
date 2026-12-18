# Plano de encerramento dos impedimentos — Supabase AgriLink

**Data de referência:** 18-12-2026  
**Projecto:** `oqcrfqtlfqwrxxmsjpaf` — AgriLink, região `sa-east-1`  
**Repositório:** `TheRuralTeam/agrilinks`, branch `main`  
**Commit de referência:** `dbc822dd4061101811c25eee2f90d7dba4732ee2`

## 1. Objectivo e regra de fecho

Este plano converte os avisos e divergências actualmente observados em tarefas técnicas com evidência de aceitação. O objectivo é obter uma base reconstruível, sem migrations pendentes, com autorização equivalente à intenção de negócio, sem findings accionáveis nos schemas geridos pela aplicação e com configuração Auth endurecida.

Não se considera concluído por:
- apagar entradas do ledger;
- criar migrations vazias ou no-op para fazer coincidir contadores;
- revogar em massa EXECUTE de RPCs;
- remover policies sem provar equivalência lógica;
- desactivar advisors ou excluir schemas para ocultar findings;
- mover/desinstalar extensões geridas pelo Supabase sem procedimento suportado.

**Distinção obrigatória:** zero findings accionáveis na superfície gerida pela aplicação é diferente de zero absoluto de avisos, incluindo objectos internos e extensões não relocatable geridos pela plataforma.

## 2. Baseline verificada

### 2.1 Estado de execução

- Supabase: `ACTIVE_HEALTHY`.
- PostgreSQL: `17.6.1.005`.
- CI no commit de referência: run `50330109070`, concluído com `success`.
- Replay limpo no commit de referência: run `50330109122`, concluído com `success`.
- Nenhuma publicação Vercel faz parte deste plano.

### 2.2 Ledger e ficheiros de migration

Leitura actual de `supabase_migrations.schema_migrations` via Supabase e listagem paginada do directório `supabase/migrations` na `main`:

| Métrica | Quantidade |
|---|---:|
| Entradas no ledger remoto | 393 |
| Ficheiros SQL locais únicos | 389 |
| Correspondências por versão exacta | 165 |
| Correspondências adicionais por nome exacto | 74 |
| Entradas remotas sem associação directa | 154 |
| — nomes vazios | 63 |
| — nomes UUID | 2 |
| — nomes legíveis sem ficheiro correspondente | 89 |
| Ficheiros locais sem associação directa | 150 |

A associação por versão/nome é apenas uma pista de proveniência; **não prova equivalência do conteúdo SQL**. Estes números substituem os snapshots anteriores desta auditoria, que foram obtidos antes da última migration e/ou com outro critério de correspondência.

**Plano de recuperação:**
1. Para cada versão remota sem associação, procurar o SQL original em todos os commits, branches, tags, PRs e caminhos históricos do repositório.
2. Para os nomes UUID e entradas sem nome, recuperar a árvore Git e o conteúdo do commit correspondente à data/versão; não inferir o SQL pelo estado actual do catálogo.
3. Para cada ficheiro local sem associação, determinar se foi aplicado sob outra versão, se é posterior e ainda pendente, ou se é um artefacto duplicado/obsoleto.
4. Comparar conteúdo SQL e efeitos de catálogo; classificar cada linha como `equivalente`, `aplicada sob outra versão`, `pendente`, `substituída`, `duplicada` ou `irrecuperável`.
5. Aplicar apenas migrations forward-only que representem alterações efectivamente necessárias. Não alterar o ledger histórico para simular proveniência.

**Critério de aceitação:** nenhuma migration activa local por aplicar; nenhuma migration remota com conteúdo divergente conhecido; cada entrada histórica sem fonte recuperável documentada com prova de pesquisa e impacto no catálogo. Se o SQL original tiver sido perdido em todas as fontes, a proveniência histórica não pode ser reconstruída com certeza; o encerramento operacional exige então um baseline verificável e reconciliação forward-only, mantendo essa limitação explícita.

### 2.3 RLS — Multiple Permissive Policies

O advisor reportou 134 ocorrências. A agregação directa de `pg_policies` identificou:

| Métrica | Quantidade |
|---|---:|
| Grupos (schema, tabela, comando, roles) com mais de uma policy permissiva | 42 |
| Policies nesses grupos | 134 |
| Policies acima de uma por grupo | 92 |
| Grupos em `public` | 34 |
| Grupos em `storage` | 8 |
| Grupos em `realtime` | 0 |

As policies abrangem condições de proprietário, administrador, suporte, comprador, fornecedor, motorista, finanças e acesso por bucket/caminho no Storage. A sobreposição é uma união OR das permissões; remover uma policy sem preservar essa união pode bloquear fluxos legítimos ou abrir acesso indevido.

**Plano de consolidação:**
1. Exportar para artefacto versionado o texto completo de cada policy, incluindo `roles`, `cmd`, `USING` e `WITH CHECK`.
2. Construir uma matriz de autorização por tabela/ação/role e por actor de negócio.
3. Consolidar apenas policies com a mesma semântica e a mesma superfície de roles; quando roles diferirem, manter separação explícita ou construir expressão equivalente com testes de role.
4. Para Storage, preservar cada condição de `bucket_id`, proprietário, pasta, entidade relacionada, estado de submissão e papel de revisão.
5. Executar testes negativos e positivos com fixtures: anon, utilizador comum, comprador, fornecedor, motorista atribuído/não atribuído, admin, suporte e financeiro.
6. Aplicar migration numa base isolada; executar replay integral e CI; só então aplicar em produção e confirmar os mesmos resultados.

**Critério de aceitação:** zero grupos com mais de uma policy permissiva na superfície gerida pela aplicação, sem qualquer aumento de acesso no conjunto de testes e sem regressões nos fluxos Marketplace, Financeiro, Chat, KYC, Veículos e Storage.

### 2.4 SECURITY DEFINER

Inventário directo em `public`:

| Métrica | Quantidade |
|---|---:|
| Funções SECURITY DEFINER no schema public | 346 |
| Executáveis por authenticated | 203 |
| Executáveis por anon | 5 |
| Funções ligadas a triggers | 81 |
| Funções authenticated sem marcador directo óbvio de auth/role guard | 13 |

As 13 funções sem marcador directo foram inspeccionadas por definição:
- existem wrappers que delegam para overloads com autenticação/validação;
- existem funções de fail-closed que lançam erro em vez de executar a operação;
- existem consultas de leitura limitada/indicadores de estado cujo acesso às tabelas é intencionalmente restrito;
- `submit_p2p_beneficiary_application_complete(..., p_consent_confirmed)` delega para overload que exige `auth.uid()`, valida consentimento, onboarding, dados bancários, documentos e ownership.
  
Esta triagem estática não substitui testes funcionais e não é prova final de autorização. Todas as 208 funções expostas a `anon`/`authenticated` permanecem no âmbito da auditoria; as 81 funções de trigger devem ser avaliadas separadamente, sem as converter em RPCs públicas.

**Plano de hardening:**
1. Gerar inventário com assinatura, owner, `proconfig/search_path`, ACL efectiva, dependências, chamadas internas, mutações e testes existentes.
2. Classificar cada função: RPC de utilizador, RPC administrativo, leitura pública, função interna, wrapper, trigger ou legado não utilizado.
3. Preferir `SECURITY INVOKER` quando grants e RLS conseguem cumprir a mesma operação.
4. Para RPCs que realmente precisam de privilégio elevado, mover a implementação para schema privado não exposto e manter wrapper público `SECURITY INVOKER` com assinatura compatível; o núcleo privado deve validar identidade, ownership, papel, consentimento, estado e separação de funções. Grants privados mínimos e ausência de exposição do schema são obrigatórios.
5. Não migrar funções com dependências, overloads, defaults, tipos compostos, retornos SETOF ou chamadas dinâmicas sem gerar e validar wrappers exactos.
6. Manter funções de trigger e rotinas internas fora do endpoint REST; limitar EXECUTE aos roles estritamente necessários.
7. Testar invocações anónimas, utilizadores não relacionados, utilizadores relacionados, administradores sem permissão específica e administradores autorizados.

**Critério de aceitação:** zero funções SECURITY DEFINER executáveis por roles públicos na schema REST exposta; todas as operações legítimas continuam acessíveis através de wrappers controlados; nenhuma função privilegiada pode ser chamada para contornar RLS ou separação de funções.

### 2.5 Auth — leaked password protection

O advisor apresenta um finding: protecção de passwords comprometidas desactivada. A documentação actual do Supabase identifica o endpoint Management API `PATCH /v1/projects/{ref}/config/auth` para actualizar a configuração Auth. A integração Supabase disponível nesta sessão não oferece uma acção para executar esse endpoint.

**Acção necessária:** activar a opção de leaked password protection em Authentication > Settings/Password Security no Dashboard do projecto. Não introduzir tokens de Management API no código ou no chat.

**Critério de aceitação:** a configuração fica activa no projecto e o advisor deixa de reportar `auth_leaked_password_protection`. Validar também signup e alteração de password com uma password fraca/comprometida em ambiente de teste, sem bloquear utilizadores existentes sem plano de comunicação.

### 2.6 Extensão pg_net

- `pg_net` está instalada em `public`, versão `0.19.5`.
- `extrelocatable=false`.
- A extensão tem 28 objectos dependentes registados.
- `ALTER EXTENSION ... SET SCHEMA` não é suportado para uma extensão não relocatable.

**Acção:** manter a extensão enquanto houver dependências de webhooks/HTTP e pedir confirmação ao suporte Supabase sobre uma eventual migração suportada. Não executar DROP/CREATE, CASCADE ou alterar o schema à força.

**Critério de aceitação:** dependências e chamadas documentadas, extensão actualizada e sem exposição desnecessária dos seus objectos. Este finding pode permanecer como excepção de plataforma, não como risco accionável da aplicação.

### 2.7 Constraint interna do Realtime

Foi encontrada uma única constraint `NOT VALID`: `realtime.messages.messages_payload_exclusive`, CHECK que impede coexistência de `payload` e `binary_payload`. Não existem constraints não validadas no schema `public`. A tabela `realtime.messages` estava vazia na verificação.

**Acção:** tratar como objecto interno do serviço Realtime. Não validar nem alterar sem orientação/documentação do Supabase; a constraint aplica-se a novas escritas mesmo enquanto `NOT VALID`.

## 3. Ordem de execução e gates

| Fase | Entrega | Gate obrigatório |
|---|---|---|
| 0 — baseline | Snapshot catalogar, exportar policies/functions/ledger e preservar evidência | Sem mutações em produção |
| 1 — proveniência | Matriz migration↔ledger↔commit↔efeito de catálogo | Sem migrations inventadas |
| 2 — RLS | Consolidação em lotes pequenos e testes por actor | Sem aumento de permissões |
| 3 — funções | Hardening por famílias, wrappers e grants mínimos | Testes de autorização positivos/negativos |
| 4 — Auth | Leaked password protection activa | Advisor limpo e teste Auth |
| 5 — extensões/Realtime | Parecer Supabase e excepções documentadas | Sem alterações destrutivas |
| 6 — reconciliação | Replay limpo, CI, diff de catálogo e advisors | Todos os gates verdes |
| 7 — produção | Aplicar migrations validadas e repetir os mesmos checks | Nenhuma divergência nova |

## 4. Definition of Done

O encerramento será aceite apenas quando:
- [ ] CI e replay limpo passam no HEAD final da `main`.
- [ ] Não existem migrations activas pendentes de aplicação.
- [ ] Cada migration remota/local está reconciliada por conteúdo/efeito ou classificada como histórico irrecuperável com evidência.
- [ ] Zero policies permissivas sobrepostas na superfície gerida pela aplicação, preservando exactamente o acesso permitido.
- [ ] Zero SECURITY DEFINER executável por anon/authenticated directamente na schema REST pública; wrappers e núcleos privados testados.
- [ ] Leaked Password Protection activa.
- [ ] Zero findings críticos e zero warnings accionáveis de segurança/performance/health na superfície gerida pela aplicação.
- [ ] Excepções Supabase-managed (`pg_net`, constraint interna Realtime) identificadas, justificadas e aceites; não escondidas por filtros.
- [ ] Verificações de catálogo pós-migration coincidem com a `main`.
- [ ] Nenhuma publicação Vercel é feita como parte desta reconciliação sem pedido separado.

## 5. Estado deste documento

Este documento é um plano de execução e não declara o encerramento. Nesta preparação não foram aplicadas novas alterações de schema em produção. A última alteração de schema conhecida continua a ser a remoção da policy duplicada de leitura pública de avatares, migration `20261218154506`, já presente na `main`.

## Referências técnicas

- [Supabase — Password security](https://supabase.com/docs/guides/auth/password-security)
- [Supabase — Update Auth config Management API](https://supabase.com/docs/reference/api/v1-update-auth-service-config)
- [Supabase — Production security checklist](https://supabase.com/docs/guides/security/production-checklist)
- [Supabase — Database linter: multiple permissive policies](https://supabase.com/docs/guides/database/database-linter?lint=0006_multiple_permissive_policies)
- [Supabase — Database linter: SECURITY DEFINER executable by anon](https://supabase.com/docs/guides/database/database-linter?lint=0028_anon_security_definer_function_executable)
- [Supabase — Database linter: SECURITY DEFINER executable by authenticated](https://supabase.com/docs/guides/database/database-linter?lint=0029_authenticated_security_definer_function_executable)
