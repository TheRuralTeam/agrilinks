# Apagar para todos — desenho de segurança

**Estado:** implementação em branch de trabalho; não aplicada à produção.
**Migration:** 20261213000200_add_chat_delete_for_everyone.sql

## Fluxo transacional

1. Só o remetente original pode iniciar a operação.
2. A RPC delete_chat_message_for_everyone bloqueia a linha da mensagem com FOR UPDATE.
3. Valida a conversa e todos os caminhos de anexos: bucket chat-files, owner igual ao remetente, conversation UUID e object UUID. Se algum metadado/path não passar, a transação aborta sem apagar a mensagem.
4. Na mesma transação cria uma linha durável em chat_attachment_deletion_queue e transforma a mensagem num tombstone genérico, limpando files e substituindo o ciphertext por um marcador não sensível.
5. O tombstone propaga-se via Realtime; clientes mostram “Esta mensagem foi apagada para todos.” e não tentam descifrar o marcador.
6. A política SELECT do Storage exige que o caminho ainda esteja referenciado por uma mensagem não apagada. Portanto, após o commit, os dois participantes perdem acesso ao objeto mesmo que a remoção física ainda esteja pendente.
7. O cliente autenticado chama a RPC claim_chat_attachment_deletions_for_participant e recebe apenas paths de filas associadas a mensagens tombstoned nas quais participa.
8. O cliente remove os objetos com Supabase Storage API remove(), sob JWT e RLS. Não existe service-role no browser e nenhum SQL DELETE é usado contra Storage em produção.
9. Depois da remoção, o cliente marca a fila como completed. Em falha, marca failed; leases processing expiradas podem ser reclamadas novamente.
10. Ambos os participantes podem concluir a limpeza, permitindo que o destinatário faça retry se o remetente ficar offline.

## Controles de segurança

- A tabela da fila tem RLS; só participantes da conversa podem ler filas de mensagens tombstoned.
- RPC de claim/complete/fail exige authenticated e verifica participação na mensagem apagada.
- A policy Storage DELETE adicional só permite apagar paths listados na fila de uma mensagem tombstoned, e apenas por um dos participantes.
- A policy Storage SELECT bloqueia leitura após tombstone.
- O caminho e bucket são validados antes de criar a fila; o Storage API continua a aplicar RLS.
- O ciphertext histórico não é descifrado pelo servidor. O marcador de eliminação não contém conteúdo da mensagem.
- Replies que apontem para a mensagem preservam a referência e passam a mostrar o tombstone.
- A operação é idempotente: repetir a RPC retorna a fila existente, sem criar segunda fila.

## Limite operacional conhecido

A remoção física é assíncrona e depende de um dos participantes voltar a abrir uma conversa (ou de a sessão ativa processar a fila). Enquanto isso, o objeto continua armazenado, mas não pode ser lido por participantes e permanece rastreado na fila; não é um objeto órfão sem referência de controlo. Esta branch ainda não instala um scheduler/worker server-side independente. Antes de declarar garantia de limpeza eventual mesmo quando ambos os participantes nunca mais voltarem, é necessário configurar e testar um worker agendado com credenciais guardadas no servidor, sem colocar secrets no browser.

## Testes adicionados

- Apenas o remetente pode iniciar a eliminação.
- A mensagem e os metadados de anexos são tombstoned atomicamente.
- O destinatário deixa imediatamente de conseguir ler o objeto através de Storage SELECT RLS.
- O destinatário pode reclamar a fila após tombstone.
- A policy DELETE permite ao participante remover o path tombstoned (testada apenas no PostgreSQL isolado; a aplicação usa Storage API).
- A fila e a RPC são idempotentes.
- Anon não pode executar as RPCs de cleanup.

## Não alegar ainda

A implementação não foi aplicada a produção e os testes desta nova migration ainda têm de passar no CI e no replay integral. A remoção física via Storage API ainda requer E2E com duas contas e objetos reais de teste. Não declarar eliminação global certificada antes desse gate.
