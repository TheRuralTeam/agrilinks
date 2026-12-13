# Runbook — backup lógico e ensaio de recuperação do Supabase AgriLink

**Project ref:** `oqcrfqtlfqwrxxmsjpaf`  
**Estado:** procedimento versionado; backup e restauro ainda não executados nem certificados.

## Objectivo

Criar uma cópia lógica privada antes de qualquer alteração ao catálogo remoto e provar que os ficheiros podem ser restaurados num PostgreSQL/Supabase isolado. O plano Free não disponibiliza backups diários geridos nem PITR; o backup lógico com Supabase CLI é a alternativa sem custo de subscrição.

## Pré-requisitos

- Supabase CLI instalado e versão registada no manifesto.
- Docker em execução (o `supabase db dump` usa Docker).
- Ligação de base de dados do projecto AgriLink, preferencialmente Session Pooler.
- Espaço privado suficiente para roles, schema e data.
- Não colocar a connection string em ficheiros versionados, issues, logs ou mensagens.

## Criar o backup

No Bash/WSL, introduzir a connection string sem a guardar no histórico do terminal:

```bash
read -rsp "Connection string do Supabase: " SUPABASE_DB_URL
export SUPABASE_DB_URL
printf '\\n'
bash scripts/backup-supabase-logical.sh
unset SUPABASE_DB_URL
```

Por omissão, os ficheiros são gravados em `$HOME/agrilink-backups/oqcrfqtlfqwrxxmsjpaf/<UTC timestamp>/`. Pode definir `AGRILINK_BACKUP_DIR` para escolher uma localização privada com espaço suficiente.

O script exporta separadamente:
- `roles.sql` — definições de papéis;
- `schema.sql` — schema, funções, triggers, policies e estrutura;
- `data.sql` — dados;
- `SHA256SUMS` — checksums dos três ficheiros;
- `MANIFEST.txt` — projecto, data, versão CLI, commit e estado da execução.

O script falha se a ligação não identificar o projecto esperado ou se algum ficheiro não for produzido. Um manifesto com `status=failed` ou `status=in_progress` não é um backup válido. Copiar o conjunto para armazenamento privado separado depois de validar os checksums.

## Limites importantes

Este backup lógico não inclui:
- ficheiros binários guardados no Supabase Storage (apenas metadados da base de dados);
- secrets e configuração de providers externos;
- configuração de Auth, chaves JWT/API, DNS e domínios;
- versões/deployments das Edge Functions que não estejam no repositório.

Antes de declarar recuperação integral, inventariar e exportar separadamente os objectos dos buckets privados, registar configuração externa sem incluir segredos no Git e confirmar que as Edge Functions versionadas correspondem às versões necessárias.

## Validar e ensaiar o restauro

1. Confirmar `MANIFEST.txt` com `status=complete`.
2. Executar `sha256sum -c SHA256SUMS` dentro da pasta do backup.
3. Preparar uma instância PostgreSQL 17/Supabase local descartável, isolada da produção.
4. Restaurar apenas nessa instância, usando as credenciais locais:

```bash
psql \
  --single-transaction \
  --variable ON_ERROR_STOP=1 \
  --file roles.sql \
  --file schema.sql \
  --command 'SET session_replication_role = replica' \
  --file data.sql \
  --dbname "$RESTORE_DATABASE_URL"
```

5. Verificar tabelas e contagens de referência, extensões, funções, triggers, policies RLS, grants, utilizadores Auth e relações de integridade.
6. Executar os testes SQL de contrato e os fluxos de leitura da Web contra a instância restaurada.
7. Registar duração, erros, contagens e limitações. O restauro só é aprovado quando as verificações terminarem sem divergências não explicadas.

**Nunca executar o ensaio de restauro contra a base de produção.** A recuperação integral do Storage e das configurações externas tem de ser ensaiada separadamente.

## Gate para alterações remotas

Não executar `db push`, `migration repair`, DDL/DML, nem aplicar migrations ao projecto remoto enquanto não existirem:
- backup lógico concluído, checksum válido e cópia off-site;
- ensaio de restauro isolado aprovado;
- inventário/backup separado do Storage e configuração externa;
- reconciliação semântica do ledger remoto com todas as migrations locais;
- sequência exacta, pré-condições, verificações pós-aplicação e plano de recuperação aprovados.

O backup é um mecanismo de recuperação, não autorização para alterar produção nem prova de que uma migration é segura.
