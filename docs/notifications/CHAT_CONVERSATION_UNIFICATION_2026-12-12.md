# AgriLink — qualidade visual e unificação de conversas

Data: 12 de dezembro de 2026  
Branch: `fix/unified-chat-experience-20261212`

## Problemas observados

- A UI apresentava o prefixo técnico `[Mensagem antiga — não cifrada]` antes de mensagens legadas em texto simples.
- Falhas de descodificação eram apresentadas como texto normal dentro da bolha, confundindo conteúdo do utilizador com estado criptográfico.
- O cliente fazia uma pesquisa legada apenas por `peer_user_id` antes de chamar `get_or_create_conversation`. Conversas criadas por versões que preenchiam `participant_id` podiam não ser encontradas por esse atalho.
- A função de criação original só procurava o par por `user_id` e `participant_id`; não reconhecia todos os registos antigos com `peer_user_id` e não serializava pedidos simultâneos para o mesmo par.
- A gestão de chaves tinha um risco: um dispositivo sem chave local podia publicar uma nova chave e substituir a chave pública existente da conta. Isso podia fazer com que mensagens novas fossem cifradas para uma chave privada que o dispositivo histórico não possuía.

## Alterações

### Apresentação das mensagens

- Mensagens legadas em texto simples passam a ser apresentadas sem prefixos técnicos.
- Falhas de descodificação passam a ter um estado visual discreto e explícito: “Mensagem protegida. Não foi possível abri-la neste dispositivo.”
- As bolhas usam melhor hierarquia visual, espaçamento, largura máxima, quebra de linha e preservação de parágrafos.
- O carregamento do histórico já não depende de conseguir inicializar uma chave local; mensagens legadas e mensagens cuja chave não esteja disponível continuam a ser listadas.

### Proteção da chave pública

- A publicação passa a usar inserção sem substituição em conflito.
- A chave pública existente é lida e comparada com a chave local.
- Um dispositivo com chave local existente continua a poder ler o histórico mesmo que a chave pública da conta tenha sido alterada anteriormente.
- Um dispositivo sem chave local não substitui uma chave pública já registada. O envio é bloqueado com uma explicação, em vez de causar rotação silenciosa.

**Limitação criptográfica:** a tabela atual mantém uma chave pública por utilizador e a chave privada permanece no IndexedDB de cada dispositivo. Isto não é um sistema multi-dispositivo com recuperação. Se a chave privada original tiver sido perdida, as mensagens cifradas para essa chave não podem ser recuperadas pelo servidor. A correção impede substituições silenciosas futuras, mas não recria chaves privadas perdidas nem descifra retroativamente mensagens inacessíveis.

### Conversa única por par

- A lista agrupa entradas pelo outro participante e apresenta uma única entrada visual por contacto.
- Todos os novos inícios de conversa usam a RPC transacional `get_or_create_conversation`.
- A RPC reconhece os formatos antigos `participant_id` e `peer_user_id`.
- Um advisory transaction lock serializa criações simultâneas para o mesmo par de utilizadores.
- Novos registos guardam os participantes numa ordem canónica e preenchem ambos os campos de compatibilidade.

### Integridade do histórico

Não se movem nem eliminam mensagens antigas nesta alteração. A chave E2EE é derivada também do `conversation_id`; mover ciphertext para outro ID sem descifrar e voltar a cifrar no cliente quebraria a descodificação. A verificação de produção anterior encontrou zero pares duplicados nas duas colunas de participante consideradas, pelo que não foi necessária qualquer consolidação destrutiva de dados.

## Verificações necessárias

- CI: lint, TypeScript, testes unitários, build e replay SQL isolado.
- Teste funcional com duas contas reais: abrir conversa a partir da lista e do perfil, trocar mensagens nos dois sentidos e confirmar uma única entrada por contacto.
- Confirmar que mensagens legadas aparecem sem prefixo.
- Confirmar que mensagens sem chave disponível aparecem como estado protegido e que o restante histórico continua acessível.
- Testar pedidos simultâneos à RPC para o mesmo par e confirmar que devolvem o mesmo ID.
- Confirmar no dispositivo destinatário a descodificação de mensagens novas. A execução da RPC ou a aprovação do build não substitui este teste.

## Segurança e produção

- A migration não altera mensagens, pagamentos, entregas, notificações antigas ou subscrições Push.
- Não são incluídas chaves privadas, conteúdos de mensagens, endpoints ou identificadores pessoais na documentação.
- Não há reprocessamento de notificações nem dados fictícios.
