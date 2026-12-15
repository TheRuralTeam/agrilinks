# AgriLink — backup, restauro e reconciliação estrutural do Supabase

**Data:** 15-12-2026  
**Projecto:** `oqcrfqtlfqwrxxmsjpaf` — PostgreSQL 17  
**Classificação:** procedimento operacional; contém instruções, não credenciais.

## 1. Objectivo e limites

Antes de qualquer alteração estrutural ou de dados em produção, provar que:
1. existe um ponto de recuperação gerido recente;
2. existe uma cópia lógica independente, íntegra e guardada fora do repositório;
3. o restauro dessa cópia funciona numa instância isolada;
4. o catálogo real e o ledger de migrations foram reconciliados semanticamente.

Um dump SQL da base não contém os objectos binários do Supabase Storage. Também não contém, por si só, secrets, configuração de Auth, DNS, providers externos ou versões de Edge Functions não versionadas. A recuperação integral exige cópias e inventários separados.

## 2. Backup gerido Supabase

No Dashboard Supabase do projecto:
- confirmar o plano e a disponibilidade de backups;
- identificar o backup concluído mais recente;
- registar timestamp, estado, retenção e opções de recuperação;
- verificar se o ponto de recuperação cobre o período anterior à janela de mudança;
- confirmar quem pode executar a recuperação e quanto tempo demora.

O histórico do projecto indica que backups diários geridos foram observados no painel. Esta nota não certifica o estado do backup em 15-12-2026; a verificação tem de ser repetida no dia da mudança.

## 3. Backup lógico independente

### 3.1 Pré-requisitos

- Supabase CLI e versão compatível com o projecto;
- Docker operacional, se exigido pela versão do CLI;
- connection string do projecto, obtida por canal seguro;
- permissões suficientes para exportar roles, schema e dados;
- disco cifrado e espaço livre;
- pasta de destino privada fora do Git e de pastas sincronizadas/publicamente partilhadas.

Não escrever a connection string em scripts versionados, ficheiros .env commitados, histórico do terminal, issues, logs ou mensagens. Não enviar dumps para o GitHub.

### 3.2 Artefactos esperados

A exportação lógica deve produzir:
- `roles.sql` — roles relevantes e respectivos atributos, quando permitido;
- `schema.sql` — estrutura, funções, triggers, policies e objectos incluídos no dump;
- `data.sql` — dados incluídos na exportação;
- `SHA256SUMS` — hashes dos ficheiros;
- `MANIFEST.txt` — projecto, timestamp UTC, versão da ferramenta, commit de referência, ficheiros, tamanhos e estado final.

O manifesto só pode marcar `status=complete` se todos os comandos terminarem com sucesso e todos os ficheiros esperados existirem e forem não vazios. Um processo interrompido deve ficar como `failed` ou `incomplete`; não reutilizar a pasta como backup válido.

### 3.3 Execução

O PR #132 adicionou os scripts `scripts/backup-supabase-logical.sh` e `scripts/backup-supabase-logical.ps1`, além de CI para validação sintáctica do Bash. Na data desta documentação, o PR #132 permanece Draft e não merged. Portanto, os scripts não devem ser presumidos disponíveis em `main`. Depois de integrados e revistos, usar o runbook/script versionado correspondente.

Se for necessário executar manualmente, seguir a documentação oficial da versão instalada do Supabase CLI e exportar separadamente roles, schema e data. Não inventar flags nem assumir que uma versão do CLI aceita os mesmos parâmetros de outra. Registar a versão exacta e os comandos efectivamente usados no manifesto.

### 3.4 Integridade e cópia

Na pasta de backup:
```bash
sha256sum -c SHA256SUMS
```

Confirmar:
- todos os hashes correspondem;
- manifesto tem `status=complete`;
- tamanhos e datas são plausíveis;
- ficheiros podem ser lidos;
- existe uma segunda cópia privada, separada do dispositivo de origem;
- permissões impedem leitura por utilizadores não autorizados.

Cifrar a pasta antes de a transportar ou armazenar em serviço externo. Guardar a chave de cifragem separadamente, nunca junto do backup. Não incluir cópias não cifradas em GitHub, telefone partilhado ou armazenamento público.

## 4. Supabase Storage e configuração externa

Exportar os objectos dos buckets separadamente, preservando:
- bucket e caminho;
- conteúdo binário;
- tipo MIME e metadados necessários;
- políticas e visibilidade privada/pública;
- contagem e tamanho por bucket;
- checksum por ficheiro ou lote.

Inventariar ainda, sem copiar valores secretos para o Git:
- variáveis/secrets de Edge Functions;
- Auth providers, redirect URLs e políticas;
- chaves e rotação aplicáveis;
- webhooks e endpoints externos;
- DNS/domínios;
- configurações de email/push;
- configurações de storage e limites.

O dump da base pode conter metadados de Storage, mas não substitui a cópia dos binários.

## 5. Ensaio de restauro PostgreSQL 17 isolado

### 5.1 Isolamento

- Usar uma instância descartável PostgreSQL 17, sem ligação à produção.
- Desactivar integrações externas e webhooks no ambiente de ensaio.
- Usar credenciais exclusivamente locais.
- Nunca apontar variáveis de restore para o host, pooler ou database de produção.
- Registar versão do PostgreSQL, extensões e parâmetros relevantes.

### 5.2 Sequência

1. Criar a instância/database vazia.
2. Restaurar roles necessários, adaptando roles geridos que não possam ser criados localmente.
3. Restaurar schema e extensões conforme dependências.
4. Restaurar dados.
5. Validar objectos e permissões.
6. Executar testes de integridade e regressão.
7. Registar duração total, erros, contagens e limitações.

Não usar `session_replication_role = replica` ou desactivar triggers indiscriminadamente sem compreender as consequências: isso pode permitir que dados inválidos entrem sem validação. O método de restore deve ser escolhido e documentado de acordo com o formato do dump e as dependências reais.

### 5.3 Verificações obrigatórias

- tabelas, colunas e tipos;
- PKs, FKs, UNIQUE, CHECK e índices;
- funções, assinaturas, SECURITY DEFINER e search_path;
- triggers e eventos;
- RLS activada e policies;
- grants por role;
- extensões e schemas;
- contagens de tabelas críticas;
- referências órfãs;
- invariantes de stock, pagamentos, allocations e histórico;
- leitura dos buckets e recuperação de ficheiros Storage;
- capacidade de autenticar perfis de teste sem usar credenciais de produção.

A aprovação exige que todas as divergências estejam explicadas. Um restore que apenas termina sem erro não é suficiente.

## 6. Reconciliação do ledger de migrations

### 6.1 Fontes de verdade

- `supabase_migrations.schema_migrations` remoto (ou o ledger equivalente confirmado);
- migrations versionadas em `supabase/migrations`;
- estado real em `pg_catalog`, `information_schema`, `pg_policies`, grants e definições de funções.

### 6.2 Inventário por versão

Para cada versão, registar:

| Campo | Descrição |
|---|---|
| Versão remota | ID exacto do ledger |
| Ficheiro Git | caminho e prefixo |
| Commit | commit que introduziu/alterou o ficheiro |
| Conteúdo | hash do ficheiro e hash/definição aplicada, se recuperável |
| Objectos esperados | tabelas, colunas, funções, triggers, policies |
| Objectos reais | resultado do catálogo |
| Classificação | equivalente / divergente / ausente / ambíguo |
| Decisão | não tocar / migration forward / reparação controlada |
| Evidência | consulta, output e timestamp |

Não associar migrations apenas porque os nomes ou datas parecem semelhantes. Migrations históricas podem ter sido renomeadas ou registadas com timestamps diferentes.

### 6.3 Consultas de catálogo

Executar SELECTs read-only para inventariar:
- tabelas/colunas em schemas relevantes;
- constraints e respectivas acções ON DELETE/UPDATE;
- índices e definições;
- funções, argumentos, owner, language, SECURITY DEFINER, proconfig/search_path e ACL;
- triggers e funções associadas;
- RLS e policies por comando/role;
- grants de tabela, sequência e função.

Guardar resultados como artefactos de auditoria privados e redigir qualquer dado pessoal ou segredo.

### 6.4 Tratamento das divergências

- **Objecto existe, migration ausente no ledger:** não reaplicar cegamente. Identificar origem e equivalência.
- **Migration consta do ledger, objecto ausente:** investigar rollback manual, drift ou migration incompleta.
- **Ficheiro difere da versão aplicada:** preparar migration forward-only, não editar retroactivamente o histórico aplicado.
- **RPC antiga continua exposta:** validar assinaturas e grants; preparar revogação/remoção com teste negativo.
- **FK com CASCADE em histórico financeiro:** avaliar preservação de ledger e migrar para RESTRICT/soft delete de forma compatível.
- **RLS/policies diferentes:** comparar semântica e grants, não apenas nomes.

## 7. Clean replay e testes

Antes de qualquer aplicação remota:
- replay de todas as migrations num ambiente vazio;
- fixtures isoladas para dependências históricas;
- testes SQL de contratos e ACL;
- testes runtime de concorrência, idempotência, duplicação e rollback;
- testes de autorização por papel;
- build, TypeScript estrito, lint e testes de aplicação.

O clean replay prova que a sequência Git constrói um ambiente vazio. Não prova que o remoto é equivalente nem substitui a reconciliação semântica.

## 8. Gates de autorização

Não aplicar migrations nem executar DDL/DML remoto até todos os itens seguintes estarem aprovados:
- [ ] backup gerido recente verificado;
- [ ] backup lógico real completo;
- [ ] checksums válidos;
- [ ] cópia privada off-site verificada;
- [ ] Storage exportado e verificado;
- [ ] restore drill PostgreSQL 17 aprovado;
- [ ] ledger reconciliado por versão;
- [ ] catálogo real comparado;
- [ ] clean replay e testes verdes no SHA exacto;
- [ ] plano de execução e recuperação revisto;
- [ ] janela e autorização explícitas registadas.

## 9. Relatório de restore drill

| Campo | Resultado |
|---|---|
| Data/hora | Pendente |
| Backup ID / timestamp | Pendente |
| Commit de referência | Pendente |
| Versão Supabase CLI | Pendente |
| Versão PostgreSQL | Pendente |
| Hashes | Pendente |
| Storage | Pendente |
| Tempo de restore | Pendente |
| RPO medido | Pendente |
| RTO medido | Pendente |
| Divergências | Pendente |
| Responsável | Pendente |
| Decisão | Não aprovado até preenchimento e revisão |

## 10. Referências

- [Supabase Backups](https://supabase.com/docs/guides/platform/backups)
- [Supabase CLI — db dump](https://supabase.com/docs/reference/cli/supabase-db-dump)
- [Supabase CLI — db restore](https://supabase.com/docs/reference/cli/supabase-db-restore)
- [Plano de encerramento técnico](PRODUCTION_CLOSEOUT_RUNBOOK_2026-12-15.md)


## Adenda de consolidação — 15-12-2026

Este documento foi incorporado na branch `release/production-consolidation-20261215` como referência operacional. As referências a PRs, SHAs, estados e contagens no corpo principal são snapshots históricos da data indicada; prevalecem os estados actuais registados em `docs/release/PRODUCTION_CONSOLIDATION_SINGLE_RELEASE_2026-12-15.md` e os resultados dos workflows associados ao SHA final. A incorporação documental não executa backup, restore, migration, alteração de dados, nem validação E2E.
