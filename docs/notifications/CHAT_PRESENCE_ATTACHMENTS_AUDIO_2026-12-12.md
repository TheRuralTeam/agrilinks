# Chat: presença, anexos cifrados e mensagens de áudio — 12/12/2026

## Resumo

Esta alteração complementa a unificação de conversas e a protecção E2EE existente. O trabalho é limitado ao chat Web; não altera a aplicação móvel.

## 1. Erro de compilação TypeScript

O strict type-check identificou que `messages.conversation_id` é `string | null`. O código passou a copiar a propriedade para uma variável local, validar `typeof conversationId === "string"` e só depois consultar/actualizar o `Map`. Não foi introduzido cast para esconder o tipo nulo.

## 2. Presença global Online / Offline

- A presença Realtime passa a usar o tópico privado `user-presence:<user-id>`, publicado pelo `AuthContext`, em vez de depender de o interlocutor estar na mesma página de conversa.
- A autorização do tópico é limitada ao próprio utilizador e a participantes que partilham uma conversa directa, validada por `realtime.messages` RLS.
- O cliente autenticado actualiza `chat_presence.last_seen_at` através de `touch_chat_presence()` a cada 20 segundos. O cliente do interlocutor consulta `get_chat_last_seen()`, RPC que confirma primeiro a existência de uma conversa partilhada.
- O estado Online vem da presença Realtime. Se o interlocutor não estiver presente, a UI apresenta a última actividade persistida:
  - menos de 1 minuto: Offline agora mesmo;
  - minutos: Offline há N min;
  - horas: Offline há N h;
  - entre 24 e 48 horas: Offline ontem às HH:mm;
  - entre 2 e 29 dias: Offline há N dias;
  - a partir de 30 dias: Offline desde DD/MM/AAAA às HH:mm.
- Se o canal não puder ser verificado, a UI mantém o estado “A verificar” em vez de inventar Online/Offline.

**Precisão:** o timestamp representa o último heartbeat confirmado, não o instante físico exacto em que o dispositivo perdeu rede ou foi desligado. Com heartbeat de 20 segundos, uma saída abrupta pode deixar a última actividade até cerca de 20 segundos antes da desconexão, além de atrasos de rede ou suspensão do navegador. O evento `pagehide` tenta actualizar a actividade no encerramento normal, mas não é garantido pelo navegador.

## 3. Ficheiros até 2 MB

- O limite do ficheiro original é validado no cliente: 2 MiB (2.097.152 bytes), por ficheiro.
- O ficheiro é cifrado no dispositivo com ECDH P-256 + HKDF-SHA256 + AES-256-GCM antes do upload.
- Apenas o blob cifrado é enviado para o bucket privado `chat-files`.
- O caminho segue `<sender-user-id>/<conversation-id>/<opaque-uuid>`, compatível com as políticas RLS existentes.
- O bucket limita o blob cifrado a 2 MiB + 16 bytes, correspondentes à tag de autenticação AES-GCM. O IV e os metadados ficam na mensagem; o limite do conteúdo original continua a ser 2 MiB.
- O destinatário descarrega o blob através de Storage autenticado e descifra localmente. Não são gerados URLs públicos.
- Os metadados antigos que não cumpram o formato E2EE não são tratados como anexos novos.

## 4. Gravação de áudio até 60 segundos

- A gravação usa `MediaRecorder` e pede permissão explícita ao microfone.
- O temporizador pára automaticamente a gravação ao atingir 60 segundos; o utilizador também pode parar manualmente.
- Antes do envio, a duração real é lida dos metadados do áudio. Gravações superiores a 60 segundos ou cuja duração não possa ser validada são rejeitadas.
- O áudio segue o mesmo fluxo de cifragem E2EE e o mesmo limite de 2 MiB por ficheiro.
- O destinatário só reproduz o áudio depois de o descarregar e descifrar no próprio dispositivo.

## 5. Segurança e compatibilidade

- As chaves privadas continuam exclusivamente no IndexedDB local; nenhuma chave privada é enviada ao Supabase.
- O servidor recebe apenas ciphertext, metadados operacionais mínimos e chaves públicas ECDH.
- As mensagens de texto continuam a usar o envelope E2EE existente.
- A migration não altera mensagens, conversas ou anexos históricos.
- As permissões de leitura de Storage continuam limitadas aos participantes da conversa.
- O estado Offline é derivado do heartbeat persistido; o estado Online depende do canal Realtime privado.

## 6. Validação automatizada

- Testes unitários do formatador de última actividade: indisponível, minutos, horas, ontem, dias e data absoluta.
- Teste PostgreSQL isolado da migration: permissões das RPCs, leitura de última actividade entre participantes, bloqueio a utilizadores sem conversa partilhada, autorização do tópico privado e limite do bucket.
- CI inclui o novo teste SQL isolado, strict TypeScript, lint, testes Vitest e build de produção.

## 7. Estado de produção — 12/12/2026

- PR #127 integrada na `main` (commit `a959a00ac36759d1809668c22fa942aa49ba3327`).
- Vercel confirmou o deployment de produção como concluído.
- Migration aplicada no Supabase de produção; a versão registada no ledger é `20261212214852`.
- Verificação read-only confirmou: tabela `chat_presence` criada com RLS activo; RPCs autorizadas para `authenticated` e bloqueadas para `anon`; política privada de presença criada.
- Bucket `chat-files` permanece privado e tem limite de 2.097.168 bytes (2 MiB + tag AES-GCM de 16 bytes). O bucket legado `chatfiles` manteve o limite anterior, sem alteração.
- Replay completo das migrations numa base isolada, testes SQL, lint, TypeScript, Vitest e build passaram antes da integração.

## 8. Validação funcional de produção ainda necessária

A infraestrutura está publicada, mas a experiência ponta a ponta ainda precisa de ser confirmada com duas contas AgriLink reais já existentes:
1. presença global: abrir sessão numa conta, navegar para fora do chat e confirmar que continua Online para a outra conta;
2. desligar a primeira conta/rede e confirmar a transição para Offline e a última actividade;
3. enviar ficheiro de 2 MiB, testar rejeição acima do limite e confirmar que apenas participantes o conseguem descarregar;
4. gravar áudio, confirmar paragem automática aos 60 segundos, reprodução no destinatário e rejeição de um ficheiro acima de 2 MiB;
5. testar permissões do microfone negadas, falha de rede e recarregamento do histórico.

Não foram criadas contas, mensagens ou anexos fictícios, nem foram enviados ficheiros ou áudios reais durante a implementação ou publicação. A entrega funcional em produção só deve ser considerada confirmada depois destes testes com contas existentes.
