# Worker agendado de limpeza de anexos E2EE

## Arquitectura

- O cliente nunca recebe a chave `service_role`.
- A função `process-chat-attachment-deletions` continua a servir pedidos autenticados pelos participantes.
- A função `process-chat-attachment-deletions-cron` é exclusiva do agendador e exige o cabeçalho `x-chat-cleanup-secret`.
- As RPCs `claim/complete/fail_chat_attachment_deletions_service` recusam qualquer JWT cujo papel não seja `service_role`; os privilégios EXECUTE são concedidos apenas a esse papel.
- O worker remove apenas caminhos UUID no bucket `chat-files`, com limite de 20 objectos por tarefa.
- Tarefas com 12 tentativas ficam em `failed` para revisão operacional; não são descartadas.
- O agendador usa `pg_cron` + `pg_net`; o segredo é lido de `vault.decrypted_secrets`.

## Pré-requisitos para activar

A migration cria o job `agrilink-chat-attachment-cleanup` a cada minuto quando pg_cron, pg_net e Vault estão disponíveis. Se o segredo ainda não existir, o job não envia pedidos. O projecto de produção já tem as três extensões instaladas.

1. Gerar um segredo forte fora do repositório (por exemplo, `openssl rand -hex 32`). Não o enviar em issues, commits ou mensagens.
2. Guardar o mesmo valor como segredo da Edge Function:

   ```sh
   supabase secrets set CHAT_CLEANUP_CRON_SECRET="<valor-gerado>" --project-ref oqcrfqtlfqwrxxmsjpaf
   ```

3. Guardar o mesmo valor no Vault, numa sessão SQL administrativa do projecto:

   ```sql
   select vault.create_secret('<valor-gerado>', 'chat_cleanup_cron_secret',
     'Autorização do worker agendado de limpeza de anexos E2EE');
   ```

   Se o nome já existir, actualizar o segredo existente em vez de criar uma segunda entrada com o mesmo nome.

4. Depois de a PR ser integrada e a migration aplicada, publicar apenas a função do agendador:

   ```sh
   supabase functions deploy process-chat-attachment-deletions-cron --project-ref oqcrfqtlfqwrxxmsjpaf
   ```

   A configuração do projecto define `verify_jwt = false`; a autorização é feita pelo segredo dedicado. A função continua a usar a chave de serviço exclusivamente no servidor.

5. Confirmar o job e as execuções:

   ```sql
   select jobid, jobname, schedule, active
   from cron.job
   where jobname = 'agrilink-chat-attachment-cleanup';

   select status, count(*)
   from public.chat_attachment_deletion_queue
   group by status
   order by status;
   ```

   Consultar também os logs da Edge Function e as respostas HTTP de `net._http_response`. Não marcar a limpeza como operacional até observar uma execução autenticada e uma tarefa real de teste controlado a passar para `completed`.

## Rollback operacional

Desactivar o agendamento sem apagar a fila:

```sql
select cron.unschedule(jobid)
from cron.job
where jobname = 'agrilink-chat-attachment-cleanup';
```

A fila e os tombstones permanecem intactos. A limpeza pode ser retomada depois de corrigir a causa e voltar a agendar o job.

## Limites de segurança

- Nunca colocar o segredo, a chave service role ou caminhos de Storage em logs públicos.
- Não activar E2EE de grupo/MLS com esta alteração; é um mecanismo de limpeza de objectos, não uma implementação de protocolo de grupo.
- Não aplicar esta migration à produção antes de a PR integrada passar replay SQL e revisão.
