# Apagar mensagens para todos — AgriLink Chat

## Garantias

- A operação é autorizada apenas ao remetente original.
- A RPC cria a fila de limpeza e grava o tombstone na mesma transação.
- O tombstone substitui o envelope E2EE por um marcador genérico e remove os metadados dos anexos.
- A política SELECT do Storage deixa imediatamente de permitir que qualquer participante leia ou descarregue os anexos tombstoned.
- A limpeza física dos bytes é executada pela Edge Function autenticada `process-chat-attachment-deletions`.
- A chave `service_role`/secret nunca é enviada ao browser, nunca é guardada no código e nunca é devolvida ao cliente.
- A Edge Function valida o JWT do participante, reclama jobs apenas através da RPC com autorização por identidade, aceita exclusivamente o bucket `chat-files` e valida cada caminho antes de chamar Storage `remove()`.
- A conclusão ou falha da fila é registada por RPC autenticada; falhas regressam à fila para retry.
- A operação é idempotente: repetir a eliminação não cria uma segunda fila nem restaura a mensagem.

## Por que a limpeza é server-side

A API Supabase Storage `remove()` exige permissões SELECT e DELETE. Conceder SELECT sobre um anexo tombstoned permitiria voltar a lê-lo, contrariando a revogação imediata. Por isso, o browser nunca tenta apagar diretamente os objetos. A Edge Function usa a chave privilegiada apenas no servidor, depois de autenticar o utilizador e obter jobs autorizados pela RPC.

A operação SQL direta sobre `storage.objects` não remove os bytes do armazenamento subjacente e não deve ser usada em produção.

## Limites e retenção

- O tombstone e a revogação de leitura são imediatos após commit.
- A remoção física é assíncrona e repetível; atualmente é acionada quando um participante volta a abrir o chat.
- Não existe ainda scheduler independente para processar jobs sem nova abertura da conversa.
- A eliminação remota não apaga cópias que o destinatário já tenha descarregado, exportado ou capturado.
- Mensagens históricas não são re-cifradas nem alteradas por esta operação.

## Verificações obrigatórias

1. Apenas o remetente pode solicitar a eliminação global.
2. A operação cria um único job por mensagem.
3. Ambos os participantes perdem acesso de leitura ao anexo imediatamente após tombstone.
4. Utilizadores não participantes não conseguem reclamar nem concluir jobs.
5. A Edge Function rejeita JWT ausente/inválido, bucket diferente, path malformado e jobs não autorizados.
6. Falhas de Storage regressam a estado retryable e não marcam a fila como concluída.
7. A chave service-role não aparece no bundle, no browser, em logs nem em respostas.
8. O replay integral e os testes E2E com duas contas devem passar antes de remover Draft/merge.
