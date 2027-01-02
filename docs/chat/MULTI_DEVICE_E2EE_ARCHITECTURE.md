# AgriLink Chat — arquitectura E2EE multi-dispositivo

**Estado:** decisão arquitectural proposta; ainda não implementada nem certificada.
**Compatibilidade:** manter leitura do envelope v1 e introduzir v2 sem reescrever mensagens antigas.

## Problema confirmado
A implementação em src/lib/chatEncryption.ts usa ECDH P-256 + HKDF-SHA256 + AES-256-GCM, com uma única linha em public.chat_encryption_keys por utilizador. A chave privada correspondente é guardada no IndexedDB local. publishPublicKey usa upsert com ignoreDuplicates e confirma que a chave publicada corresponde à chave local; não substitui uma chave existente silenciosamente.
Consequência: um segundo browser/dispositivo não tem a chave privada do primeiro. A chave pública não permite recuperar a chave privada. Alterar a chave pública para a do novo dispositivo quebraria o acesso do dispositivo anterior e não é solução válida.

## Decisões
1. Não desactivar E2EE nem guardar plaintext no servidor.
2. Não substituir nem eliminar a chave v1 existente durante o registo de dispositivos.
3. Cada instalação terá identificador e par de chaves próprios; chave privada não exportável por defeito.
4. Mensagens futuras serão cifradas no cliente para todos os dispositivos activos autorizados do emissor e destinatário. O envelope contém ciphertext por device_id.
5. O remetente também recebe envelope para cada um dos seus dispositivos, permitindo sincronizar mensagens enviadas.
6. A versão v1 permanece legível no dispositivo original; o cliente suporta v1 e v2 durante a migração.
7. O histórico v1 não fica automaticamente disponível num dispositivo novo. Exige emparelhamento explícito e transferência cifrada de chaves, consentimento e verificação de fingerprint.
8. Revogar um dispositivo impede cifragem de novas mensagens para ele. Dados já recebidos não podem ser apagados retroactivamente.
9. Grupos exigem protocolo padronizado e auditável, preferencialmente MLS/OpenMLS após revisão; não reutilizar o modelo pairwise como protocolo de grupo.
10. Não migrar dados nem alterar chaves existentes sem testes e rollback.

## Modelo de dados proposto
Tabela public.chat_devices: id UUID por dispositivo; user_id UUID proprietário; public_key JSONB JWK; key_version; device_label opcional; created_at; last_seen_at; revoked_at; key_fingerprint.
Índices únicos por dispositivo e fingerprint dentro do utilizador. RLS: utilizadores consultam apenas chaves públicas necessárias aos participantes; só o proprietário regista metadados permitidos ou revoga os próprios dispositivos. Nenhuma chave privada no servidor.
A migração deve registar a chave v1 actual como dispositivo legado sem alterar o material criptográfico publicado. A associação deve ser idempotente e validada pelo fingerprint.

## Envelope v2
Prefixo reservado: agrilink-e2ee:v2:.
O envelope contém versão, algoritmo, IDs de conversa/emissor, nonce e lista de envelopes por dispositivo. Cada envelope é derivado por ECDH + HKDF com contexto que inclua versão, conversa, remetente e destinatário, e cifra o conteúdo com AES-GCM e nonce independente. Validar dispositivos revogados, duplicados, destinatários fora da conversa e envelopes em falta.
A estrutura final, AAD e derivação devem ser revistas criptograficamente antes de produção. Este documento não é especificação criptográfica certificada.

## Emparelhamento de dispositivos
- Dispositivo autorizado inicia emparelhamento e mostra QR/código de curta duração.
- Novo dispositivo gera par de chaves local e apresenta chave pública efémera.
- Ambos confirmam fingerprint/código por canal visual.
- Dispositivo antigo cifra material de recuperação/histórico para a chave pública do novo; servidor retransmite apenas ciphertext opaco com expiração curta.
- Confirmação nos dois dispositivos; pedido de uso único, expirável e auditado sem conteúdo de chave.
- Sem dispositivo antigo, recuperação só usa mecanismo previamente configurado (ex.: recovery key/passphrase com KDF forte). Sem isso, histórico antigo é irrecuperável; não criar bypass administrativo.

## Revogação e rotação
- Revogar dispositivo marca-o inactivo e remove-o dos destinatários de novas mensagens.
- Alertar sessões restantes e permitir ver/revogar dispositivos.
- Manter versões e envelopes antigos segundo a política de retenção.
- Testar concorrência entre revogação e envio.
- Um dispositivo comprometido pode conservar dados já descifrados; explicar este limite na UI.

## Plano de migração
1. Inventariar chamadores de chatEncryption.ts, anexos, áudio, mensagens, RLS e realtime.
2. Criar testes de compatibilidade v1 e fixtures criptográficas reproduzíveis.
3. Adicionar registo de dispositivos e RLS sem tocar nas linhas v1.
4. Implementar envelope v2 para texto, incluindo remetente e todos os dispositivos activos dos dois participantes.
5. Implementar pairing/recuperação e UI de gestão de dispositivos.
6. Estender o protocolo a anexos/áudio.
7. Testar duas contas e pelo menos três dispositivos, revogação, offline, retry, concorrência e perda de sessão.
8. Testar desktop/mobile e Realtime.
9. Replay completo de migrations, CI, RLS adversarial e revisão criptográfica independente.
10. Deploy faseado; activar v2 por feature flag apenas com clientes compatíveis e rollback.

## Critérios de aceitação
- Mesma conta envia/recebe em pelo menos dois dispositivos autorizados e descifra mensagens novas em ambos.
- Conta diferente ou dispositivo não registado não descifra.
- Dispositivo revogado deixa de receber envelopes futuros após confirmação da revogação.
- Mensagens v1 continuam legíveis no dispositivo que conserva a chave antiga.
- Nenhum plaintext ou chave privada aparece em Postgres, logs, RPCs, analytics ou Storage.
- Realtime, histórico, replies, anexos, áudio, leitura e eliminação continuam funcionais.
- Perda de todos os dispositivos/recovery key é tratada sem prometer recuperação impossível.