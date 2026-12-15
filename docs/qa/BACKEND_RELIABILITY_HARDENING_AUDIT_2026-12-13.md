# Auditoria de fiabilidade e endurecimento do backend — 13-12-2026

## Estado e âmbito

Auditoria read-only ao projecto Supabase `oqcrfqtlfqwrxxmsjpaf`, complementada pela validação do PR #130. Não foram executados DDL/DML, aplicação de migrations, alteração de Auth, deploy de Edge Functions ou operações financeiras nesta auditoria.

O objectivo operacional é reduzir falhas, limitar o impacto de incidentes, preservar dados e tornar a recuperação testável. Não existe garantia técnica de disponibilidade ou ausência absoluta de falhas.

## Validação de código no PR #130

HEAD consultado: `65eb85493e68c6070966e5a09691becf9e2528bf`.

- CI push #3066: success.
- CI pull_request #3067: success.
- Supabase clean migration replay pull_request #1383: success.
- Driver freight notification SQL #355: success.
- Supabase clean migration replay push #1382: pendente no último estado consultado.
- PR #130 permanece aberto, Draft e não merged.

O clean replay de PR valida a reconstrução local desde zero. Não prova que o catálogo de produção é equivalente nem que a migration foi aplicada remotamente.

## Findings Supabase Advisors

Snapshot de `get_issues(type=all, severity=info)`:

| Finding | Ocorrências afectadas | Prioridade de tratamento |
|---|---:|---|
| SECURITY DEFINER executável por anon | 3 funções | P1 — validar exposição e intenção |
| SECURITY DEFINER executável por authenticated | 131 funções | P1 — inventário por função e revisão de autorização |
| RLS auth initplan | 137 policies | P2 — optimização sem alterar semântica |
| Multiple permissive policies | 173 ocorrências | P1/P2 — verificar OR lógico e duplicação |
| Foreign keys sem índice de cobertura | 77 | P2 — avaliar selectividade e workload |
| Índices sem uso observado | 70 | P3 — não remover sem janela de observação |
| RLS activo sem policies | 32 tabelas | P1 — confirmar isolamento pretendido |

As contagens são do snapshot do Advisor, não equivalem a 32 tabelas publicamente expostas nem a 173 vulnerabilidades. Uma tabela privada sem policy pode estar intencionalmente inacessível a clientes. Uma função SECURITY DEFINER executável por authenticated pode ser um endpoint intencional se validar autorização internamente.

### Funções públicas SECURITY DEFINER analisadas

As três funções sinalizadas para `anon` têm `search_path = ''`:

- `public.get_current_legal_documents()`: leitura apenas de documentos legais publicados; exposição pública parece intencional, confirmar que os campos publicados não contêm rascunhos/dados internos.
- `public.submit_public_contact(...)`: endpoint público de contacto; valida entradas e aplica rate limit em `api_rate_limits` e deduplicação temporal. O fallback de IP `unknown` cria um bucket partilhado caso os headers não estejam disponíveis; validar comportamento operacional e evitar que esse fallback cause bloqueio global.
- `public.validate_agent_code(text)`: valida código de agente e aplica rate limit. A resposta booleana reduz exposição directa, mas deve ser revista contra enumeração, abuso distribuído e políticas de rate limiting.

Não revogar EXECUTE automaticamente: isso poderia quebrar páginas públicas e fluxos legítimos. A decisão deve ser por contrato de API, teste de abuso e ACL explícita.

## Divergências remotas já confirmadas e ainda por corrigir

- RPC legada `submit_freight_quote(uuid,text,numeric,numeric,integer)` ainda instalada/executável.
- Guard de elegibilidade de motorista e trigger de atribuição ainda ausentes.
- Controlos/histórico de beneficiários P2P ainda ausentes.
- `pre_orders.product_unit_snapshot` ainda ausente.
- A sequência local contém migrations forward-only para estes pontos, mas não foram aplicadas remotamente.

Objectos remotos existentes que também constam de migrations de reposição do contrato devem ser comparados semanticamente antes de qualquer DDL. A mera presença/ausência pelo nome não autoriza recriação.

## Backup e recuperação — correcção importante

A documentação actual do Supabase indica que os projectos Free não recebem backups diários geridos pela plataforma, mas recomenda exportações lógicas regulares com Supabase CLI `db dump` e armazenamento off-site. Logo, existe uma via gratuita para obter backup lógico; não é correcto concluir que não há qualquer forma de backup.

Referência oficial: https://supabase.com/docs/guides/platform/backups

Plano obrigatório antes de alterar produção:

1. Fazer dump lógico de roles relevantes (quando permitido), schema e dados, além de exportar Storage separadamente; o dump SQL não contém os objectos binários do Storage.
2. Guardar os artefactos cifrados fora do repositório, com controlo de acesso e checksum.
3. Verificar o conteúdo com `pg_restore --list` (para formato custom) ou validação equivalente para SQL.
4. Restaurar numa instância PostgreSQL/Supabase isolada e validar schema, dados, extensões, funções, triggers, policies, grants e contagens/invariantes críticas.
5. Registar RPO/RTO medidos e o responsável pela recuperação.
6. Repetir exportações antes de cada janela de migrations e estabelecer rotina periódica.
7. Nunca incluir connection strings, tokens ou dumps com dados pessoais neste repositório.

O backup ainda não foi produzido nem restaurado nesta auditoria. A capacidade de exportar depende de obter uma connection string/credencial de leitura com permissões suficientes num ambiente seguro.

## Sequência de endurecimento proposta

### P0 — Integridade e segurança transaccional
- Resolver RPC legada de frete e guard de atribuição de motorista.
- Restaurar controlos P2P e auditoria append-only.
- Preservar histórico de marketplace, pagamentos, entregas e auditoria contra hard delete/cascatas.
- Snapshot comercial imutável na pré-compra.
- Verificar reconciliação bancária independente, idempotência e exactamente três allocations antes de qualquer release.
- Falha fechada: nenhum release, atribuição ou transição sensível se faltar evidência.

### P1 — Segurança de API e identidade
- Inventariar as 134 funções SECURITY DEFINER sinalizadas (3 anon + 131 authenticated), incluindo owner, search_path, ACL, validação de actor, autorização funcional e efeitos laterais.
- Manter acessos públicos apenas quando fazem parte de um contrato explícito e estão limitados por validação/rate limit.
- Rever as 32 tabelas RLS sem policies por schema, grants, exposed schemas e chamadas indirectas por funções SECURITY DEFINER.
- Rever policies permissivas em pares e validar a lógica OR; não consolidar policies sem testes equivalentes.
- Activar protecção contra passwords comprometidas após confirmar configuração de Auth e compatibilidade com o fluxo de registo.

### P2 — Performance e capacidade
- Corrigir RLS initplan em lotes pequenos, com comparação de EXPLAIN e testes de autorização antes/depois.
- Priorizar índices de FKs por tabelas de maior volume e queries reais; medir antes/depois.
- Rever políticas permissivas duplicadas e índices alegadamente não usados apenas após período representativo de tráfego.
- Definir limites/paginação, timeouts, retry com backoff e circuit breakers nos serviços externos.

### P3 — Operação e observabilidade
- Alertas para falhas de Edge Functions, filas/outboxes pendentes, erros de webhook, falhas de login, saturação de conexões, latência e crescimento de storage.
- Correlation IDs e logs estruturados sem dados bancários, tokens, documentos ou PII desnecessária.
- Dead-letter/reprocessamento idempotente para notificações e tarefas assíncronas.
- Testes de falha: timeout, duplicação, concorrência, indisponibilidade externa, reconexão, restart e replay.
- Runbooks de incidentes, rollback, restore e reconciliação.

## Gates para aplicação remota

Nenhuma migration deve ser aplicada remotamente até:
- backup lógico concluído e restauro de ensaio aprovado;
- ledger reconciliado semanticamente;
- SQL da migration revisto contra o schema real;
- plano de aplicação por lote e rollback documentado;
- clean replay e testes de regressão verdes no SHA exacto;
- confirmação explícita da janela e autorização do responsável.

Após cada lote: validar catálogo, grants, RLS, triggers, invariantes, logs e workflows antes do lote seguinte.

## Estado

- Auditoria read-only: concluída para os findings listados.
- Correcção de segurança do snapshot comercial: commit no PR; workflows CI e clean replay pull_request aprovados.
- Clean replay push: pendente no último snapshot.
- Backup lógico e restore drill: por executar.
- Aplicação remota: não executada.
- Browser E2E/Preview: continua dependente de Preview acessível no SHA exacto.
- Certificação E2E de produção: não aprovada.


## Adenda — verificação directa do catálogo e preparação de recuperação (13-12-2026)

### Estado remoto observado

- Projecto `oqcrfqtlfqwrxxmsjpaf`: `ACTIVE_HEALTHY`, PostgreSQL 17.6.1, região `sa-east-1`.
- O ledger remoto continua a terminar em `20261212214852`; as migrations forward-only desta branch ainda não estão aplicadas.
- `pre_orders.product_unit_snapshot`: ausente.
- Guard privado de atribuição de motorista e trigger em `freight_loads`: ausentes.
- `p2p_beneficiary_controls` e `p2p_beneficiary_control_events`: ausentes.
- `freight_load_location_history` existe, mas ainda não tem `client_sample_id`; `freight_load_locations` ainda não tem `sampled_at`. A idempotência da outbox GPS não está, portanto, instalada no remoto.
- `payment_refunds`, `freight_load_location_history` e `freight_settlements` já existem remotamente; a presença das tabelas não prova equivalência integral do contrato.
- Permanecem instaladas as duas assinaturas de `submit_freight_quote`: a antiga de 5 argumentos e a actual de 11 argumentos. Ambas são `SECURITY DEFINER` e executáveis por `authenticated` e `service_role`. A RPC antiga é um bypass P0 a remover através da migration forward-only depois da reconciliação.
- A função de 11 argumentos encontrada no remoto é `submit_freight_quote(uuid,text,numeric,numeric,integer,uuid,double precision,double precision,double precision,double precision,boolean)`; não assumir equivalência com uma assinatura local sem comparar a definição completa.

### Findings de segurança e saúde

- Supabase Advisors: nenhum finding de severidade `critical` no snapshot; as verificações de segurança, performance e health responderam como `complete`.
- Consulta directa: 0 tabelas públicas sem RLS; 21 tabelas públicas com RLS e sem policies; 34 combinações tabela/operação com múltiplas policies permissivas; 243 funções públicas `SECURITY DEFINER`; 3 destas são executáveis por `anon`.
- As três funções públicas anon identificadas são `get_current_legal_documents()`, `submit_public_contact(text,text,text,text)` e `validate_agent_code(text)`. Não revogar em massa: são superfícies públicas deliberadas e requerem validação de contrato, rate-limit e testes negativos.
- Tabelas com RLS e sem policies podem estar intencionalmente fechadas para acesso directo; verificar grants e caminhos de acesso por RPC antes de qualquer alteração.

### Preparação de backup

- Adicionado `scripts/backup-supabase-logical.sh`: exporta roles, schema e data com Supabase CLI, limita permissões locais, cria checksums e marca execuções incompletas como falhadas.
- Adicionado `docs/ops/SUPABASE_BACKUP_AND_RESTORE_RUNBOOK.md`: documenta execução, verificação, ensaio de restauro isolado e limites do backup.
- O CI inclui validação sintáctica `bash -n` do script, sem credenciais nem acesso à produção.
- O script foi validado localmente com mocks: sintaxe Bash, criação dos três artefactos, permissões `0600`, checksums e manifesto `status=complete`. **Isto não é um backup real**: não houve ligação ao Supabase, dump de dados reais ou ensaio de restauro.
- O backup não inclui os binários do Storage, secrets/configuração externa nem configurações de Auth; estes elementos exigem inventário e cópia separados.

### Decisão operacional

Não executar migrations, DDL/DML, `db push` ou `migration repair` no projecto remoto antes de:
1. criar backup lógico real e validar checksums;
2. copiar o backup para armazenamento privado off-site;
3. ensaiar o restauro numa instância isolada PostgreSQL 17/Supabase;
4. exportar e validar separadamente os objectos de Storage e a configuração externa;
5. concluir a matriz semântica de todas as migrations ausentes/divergentes e aprovar a sequência de aplicação.

Nenhuma alteração de schema, dado, pagamento ou configuração foi aplicada ao Supabase remoto nesta adenda.
