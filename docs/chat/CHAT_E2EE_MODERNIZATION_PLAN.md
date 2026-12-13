# AgriLink Chat — Modernização E2EE integral

**Estado:** RFC de implementação — não é certificação de segurança  
**Âmbito:** Web first; mobile later  
**Base:** `main` em `b9676e7de07edc13a761310aaff8f35217aff59a`

## Decisões vinculativas

1. E2EE integral é requisito prioritário. O cliente cifra antes do upload; o servidor nunca recebe plaintext de mensagens, anexos ou áudio.
2. Não implementar antivírus server-side sobre anexos cifrados nem afirmar que o servidor analisou o conteúdo. Isso exigiria acesso ao plaintext e alteraria a garantia E2EE.
3. Não executar HTML, SVG ativo, scripts, macros, executáveis ou conteúdo incorporado. Pré-visualizações devem usar renderização segura, com CSP e isolamento; formatos não seguros são recusados.
4. Não alterar nem re-cifrar mensagens históricas sem uma estratégia de compatibilidade e recuperação de chaves testada.
5. Nenhuma migration de produção, alteração de secrets, envio de mensagens de teste ou publicação direta em `main` nesta fase.
6. Grupos exigem protocolo explícito de gestão de chaves. Não reutilizar a cifragem pairwise atual como se fosse cifragem de grupo.

## Estado confirmado na base

- `src/lib/chatEncryption.ts`: ECDH P-256 + AES-GCM para conversas individuais; chaves privadas mantidas no dispositivo.
- `public.chat_encryption_keys`: chave pública por utilizador, versão atual 1.
- `public.messages`: novas mensagens têm de usar o prefixo `agrilink-e2ee:`.
- `public.conversations`: modelo legado de conversas diretas com `user_id`, `participant_id` e `peer_user_id`.
- Bucket `chat-files`: privado, limite atual 2 MiB + tag AES-GCM; anexos cifrados no cliente.
- Presença e áudio existentes foram introduzidos na migration `20261212214852_chat_presence_and_attachment_limits.sql`; o áudio atual tinha limite de gravação de 60 segundos.

## Estado de implementação — 2026-12-12

### Implementado nesta branch (ainda sujeito a CI e revisão)
- `ChatAttachment.tsx`: pré-visualização local de JPEG, PNG, GIF, WebP, PDF e áudio suportado, após descifragem E2EE no dispositivo.
- Validação do path de Storage, identidade da conversa, UUID, tamanho e assinatura/magic bytes para formatos com preview.
- PDF é aberto num iframe sandbox sem permissões de script; SVG, HTML, macros e executáveis não são renderizados.
- Formatos sem preview são descifrados como `application/octet-stream` e descarregados apenas após ação explícita; não são executados no chat.
- URLs temporários são revogados no ciclo de vida do componente.
- Áudio individual: limite de gravação alterado para 240 segundos, bitrate solicitado de 24 kbit/s para caber no limite atual de 2 MiB, preview/reprodução antes do envio e botões explícitos para enviar ou cancelar.
- O áudio só é enviado após confirmação; gravação parada não cria automaticamente mensagem nem objeto no Storage.
- Layout do chat: altura dinâmica `100dvh`, área de mensagens com scroll próprio, footer fixo no fluxo e respeito pela safe area inferior em dispositivos móveis.

### Implementado adicionalmente nesta continuação
- Responder a uma mensagem: coluna `reply_to_message_id`, referência persistida no mesmo registo de conversa, quote local no balão e indicação da mensagem respondida no compositor.
- A referência é metadado não secreto; o conteúdo original e a resposta permanecem cifrados pelo envelope E2EE existente.
- Trigger PostgreSQL rejeita referências inexistentes, auto-referências e mensagens de outra conversa.
- Apagar para mim: RPC autenticada `hide_chat_message_for_me(uuid)` e tabela privada `chat_message_hidden`; a mensagem desaparece persistentemente apenas na vista do utilizador que pediu a eliminação; eventos Realtime sincronizam essa ocultação com outras sessões autenticadas da mesma conta.
- O outro participante continua a receber e a ver a mensagem original e os anexos cifrados na operação “apagar para mim”.
- “Apagar para todos” foi acrescentado com RPC transacional: bloqueio da mensagem, validação de paths, fila persistente e tombstone comum para os dois participantes.
- O tombstone limpa os metadados de anexos e bloqueia imediatamente a leitura Storage por RLS. Como o Storage `remove()` exige SELECT + DELETE, a limpeza física é executada pela Edge Function autenticada `process-chat-attachment-deletions`: o JWT do participante só autoriza reclamar/concluir os seus jobs; a chave service-role fica exclusivamente no servidor e é usada apenas para remover paths validados do bucket `chat-files`.
- A fila suporta idempotência, leases expiradas e retry; objetos pendentes permanecem inacessíveis e rastreados. A Edge Function processa até 20 jobs por chamada quando um participante abre a conversa; ainda não existe scheduler independente, pelo que a remoção física de jobs pendentes pode aguardar uma nova abertura do chat.
- A PR inclui fixtures e testes SQL isolados para replies, ocultação por utilizador, autorização de eliminação global, tombstone, bloqueio de leitura Storage e policy de remoção.

### Ainda não implementado / não certificado
- Eliminação para todos e remoção segura dos objetos Storage ainda não implementadas. A função atual é deliberadamente apenas “apagar para mim”.
- Grupos E2EE: bloqueado até integração de protocolo de grupo auditável (preferência por MLS ou alternativa padronizada), incluindo identidade por dispositivo, convites, remoções, rotação e gestão de histórico; não criar criptografia caseira. Ver `docs/chat/GROUP_E2EE_PROTOCOL_DECISION.md`.
- Watermark: asset oficial ainda carece de inspeção visual; não usar logo incompleto ou inventar recorte.
- Preview específico de formatos Office e outros documentos complexos: ainda não existe; o fallback é download inerte.
- Testes de integração com duas contas e dispositivos reais ainda pendentes.
- Foram criadas migrations e fixtures apenas na branch. Nenhuma migration foi aplicada em produção, nenhum secret foi alterado e nenhum dado real foi criado/modificado.

### Limites técnicos atuais
- O áudio mantém o limite original do bucket de 2 MiB por objeto cifrado. O bitrate de 24 kbit/s é uma solicitação ao browser, não garantia universal; se o browser produzir um ficheiro acima do limite, o envio é recusado sem aumentar o bucket.
- A validação de magic bytes no cliente é uma defesa adicional, não um antivírus. E2EE impede inspeção server-side do plaintext.
- O sandbox de PDF reduz a exposição do documento, mas não constitui garantia absoluta contra vulnerabilidades do motor PDF do browser.
- A alteração de UI não substitui testes cross-browser, acessibilidade, RLS adversarial e E2E.

### Próxima sequência
1. Aguardar e corrigir todos os checks do PR.
2. Adicionar testes unitários para magic bytes, paths inválidos, limites e ciclo de vida de object URLs.
3. Passar os testes isolados da migration delete-for-everyone e replay completo desde zero.
4. Fazer E2E com duas contas autorizadas para tombstone, revogação imediata de leitura, Storage API remove e retry de fila.
5. Fazer QA cross-browser e rever o watermark em desktop/mobile.
6. Fazer spike WASM isolado de OpenMLS 0.10.0 e obter revisão criptográfica independente antes de implementar grupos.
7. Avaliar worker agendado server-side para limpar filas mesmo quando ambos os participantes não voltarem ao chat.
8. Atualizar este documento com resultados efetivamente observados; só então retirar Draft e propor merge.

---

## Plano de implementação por etapas

### Fase 0 — Baseline e compatibilidade
- Mapear todos os usos de `Messages.tsx`, `ChatAttachment.tsx`, `chatEncryption.ts`, tabelas, policies, RPCs e Storage.
- Criar testes de regressão para conversas diretas, leitura, presença, E2EE, anexos e áudio.
- Confirmar o conteúdo real do asset de marca antes de o usar como watermark.
- Não alterar contratos de dados enquanto os consumidores e políticas não estiverem mapeados.

### Fase 1 — Experiência de mensagens individuais
- Layout desktop em painel dividido e navegação mobile em ecrã completo, com safe areas e sem overflow horizontal.
- Respostas a mensagens com referência autenticada à mensagem na mesma conversa; texto de preview permanece cifrado e só é revelado localmente.
- Preview de imagem no cliente depois da descifragem, com object URLs revogadas e sem URLs públicas.
- PDF e documentos: preview local isolado e sem execução de conteúdo ativo; fallback seguro para formatos não suportados.
- Watermark apenas com o símbolo oficial da folha, depois de confirmar que o asset existente contém apenas esse símbolo.

### Fase 2 — Áudio
- Limite de 240 segundos.
- Máquina de estados explícita: idle, recording, preview, uploading, sent, cancelled e error.
- Parar gravação apresenta pré-visualização; envio exige ação explícita; cancelar descarta os dados temporários.
- Reproduzir localmente antes do envio; limpar MediaStream tracks, object URLs e buffers.
- Eliminação autorizada e consistente do registo e do objeto cifrado.
- Dimensionar limites de upload com base em bitrate/codec e limites reais do Storage; não aumentar o bucket sem testes de abuso e custo.

### Fase 3 — Grupos E2EE
- Modelo próprio de grupos e membros com papéis, convites, remoções e auditoria de membership.
- Cada dispositivo autorizado recebe material de chave de grupo cifrado para a sua chave pública.
- Rotação obrigatória da chave quando um membro é removido; mensagens futuras não podem ser descifradas pelo membro removido.
- Novos membros não recebem automaticamente chaves antigas; histórico anterior só se houver decisão explícita e envelope de chave autorizado.
- Validar replay, concorrência, dispositivos múltiplos, utilizadores removidos, revogação e recuperação.
- Avaliar adoção de protocolo padronizado e auditável para grupos (por exemplo MLS) antes de desenhar criptografia proprietária. Não inventar protocolo criptográfico.

### Fase 4 — Defesa em profundidade de anexos
- Allowlist conservadora de formatos e extensões; validação por assinatura/magic bytes, tamanho, dimensões, duração e consistência MIME/extensão no cliente.
- Cifrar no cliente antes de Storage; paths opacos; buckets privados; RLS por membership e autorização de conversa.
- Rejeitar executáveis, scripts, HTML, SVG ativo, macros e formatos ambíguos.
- Nunca renderizar conteúdo não confiável na origem principal da aplicação. PDF/office deve ser tratado por viewer isolado ou convertido localmente em preview inerte.
- Limitar frequência, tamanho, concorrência e quota; proteger contra decompression bombs e ficheiros com dimensões/duração excessivas.
- A validação local reduz risco, mas não equivale a antivírus server-side nem garante deteção de malware. O servidor só pode validar metadados e ciphertext sem quebrar E2EE.

### Fase 5 — Eliminação e retenção
- Definir separadamente “eliminar para mim” e “eliminar para todos”.
- Usar tombstones/soft delete para consistência entre dispositivos e evitar reanimação por sincronização.
- Remover objetos cifrados através de operação autorizada no servidor; nunca usar service-role no cliente.
- Documentar limites: eliminação remota não apaga cópias já descarregadas, exportadas ou capturadas pelo destinatário.

## Critérios de aceitação

- Duas contas reais autorizadas trocam mensagens e anexos E2EE; utilizador não participante não consegue ler nem obter objetos.
- Nenhum plaintext de mensagens, anexos, áudio ou metadados sensíveis aparece em logs, RPCs, Storage, analytics ou previews remotos.
- Testes negativos para anon, não membros, membro removido, object path manipulado, IDs de conversa adulterados e mensagens de outra conversa.
- Imagens mostram preview local após decrypt; PDF/documentos são apresentados em ambiente isolado ou recusados com mensagem clara.
- Áudio: 240 s no máximo, revisão antes do envio, cancelar não cria mensagem nem objeto órfão; erros de permissão/codec/upload são recuperáveis.
- Reply só aponta para mensagem da mesma conversa e só é revelado após decrypt.
- Grupos: rotação e revogação comprovadas por testes criptográficos e funcionais, incluindo utilizador removido e novo dispositivo.
- CI: lint, TypeScript strict, Vitest, build, replay integral das migrations desde zero e testes RLS.
- Testes E2E com duas contas de teste autorizadas antes de declarar o fluxo certificado.

## Riscos e limites

- Perda da chave privada local pode tornar histórico irrecuperável; recuperação multi-device exige protocolo separado.
- E2EE impede inspeção server-side do plaintext. Não declarar proteção antivírus integral.
- Aumentar limites de anexos pode elevar custos e superfície de abuso; avaliar bitrate, quotas e limites de Storage antes de qualquer migration.
- A aplicação mobile não faz parte deste primeiro âmbito; o formato de envelopes e versões criptográficas deve, contudo, ser documentado para futura compatibilidade.

## Sequência segura

1. Baseline de código e testes.
2. UI individual + previews locais + replies.
3. Áudio 240 s e eliminação segura.
4. Protocolo e implementação de grupos.
5. Reforço Storage/RLS e testes adversariais.
6. Replay e CI completos.
7. Testes E2E autorizados com duas contas.
8. Revisão humana do PR; só depois integração em `main` e deployment controlado.
