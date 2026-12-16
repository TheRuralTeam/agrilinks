# AgriLink — experiência unificada de compra, comunicação e confiança
**Data:** 16 de Dezembro de 2026  
**Branch de trabalho:** `feat/unified-commerce-experience-20261216`  
**Base:** consolidação PR #139, sem merge nem deployment.

## Regras de execução
- Não criar deployments por commit. Não fazer merge nem deployment sem autorização expressa posterior.
- Cada funcionalidade só muda para concluída depois de implementação de frontend + backend + migrations/RLS/RPC/Storage aplicáveis + testes automatizados + validação operacional.
- Distinguir migrations aplicadas em produção, código apenas na branch e funcionalidades ainda sem validação autenticada.
- Não substituir o livro-razão financeiro, reconciliação independente, histórico imutável ou E2EE existentes por estados de UI.
- Não activar pagamentos/libertações apenas por comprovativo submetido pelo comprador.

## 1. Compras e negociação — requisito funcional
### Experiência do comprador
- Rota `/minhas-compras` com separadores: **Realizadas**, **Pendentes**, **A aguardar** e histórico/concluídas, com contagens derivadas de dados reais.
- Cada compra é uma unidade independente, com estado comercial, financeiro e logístico apresentados separadamente.
- Cada linha/cartão abre um modal responsivo, com branding AgriLink, progresso, resumo, intervenientes, eventos, pagamentos, chat, transporte, comprovativos, suporte e avaliações.
- O modal deve ser utilizável em telemóvel e desktop; conteúdo extenso com truncagem contextual, expansão e scroll interno; sem overflow horizontal.
- A rota antiga `/pagamento/:purchaseId` deve abrir a mesma experiência/modal por deep-link, sem duplicar lógica.

### Máquina de estados
- Comercial: pedido submetido → fornecedor aceita/recusa → preparação → entregue/concluído/cancelado, com transições autorizadas.
- Financeiro: intenção → comprador declara envio/anexa comprovativo opcional → confirmação independente do meio de recepção escolhido → reconciliação → alocações → payout. Declaração do comprador não significa crédito bancário.
- Logístico: proposta de frete → aprovação → atribuição → fornecedor entrega carga ao motorista → motorista confirma recolha → localização partilhada → prova de entrega → comprador confirma recepção.
- Os três eixos são independentes; o modal não deve colapsá-los num único estado ambíguo.

### Pagamento manual/P2P e divergências
- Comprador pode registar referência e/ou comprovativo no modal; o acto fica registado como declaração, nunca como confirmação bancária.
- Para método institucional, AgriLink confirma o crédito através do canal bancário/meio de recepção configurado.
- Para P2P, o operador autorizado confirma ou rejeita o recebimento.
- Se comprador declarar envio e receptor negar, criar caso de divergência; solicitar extrato/histórico da conta ao receptor no próprio fluxo, em PDF/JPG/PNG/WebP, com validação de MIME, tamanho, Storage privado e acesso restrito.
- Encaminhar caso e evidências para fila de suporte; atribuição a agente/equipa apenas por admin autorizado; trilho auditável de atribuição, resposta, reatribuição e resolução.
- Enquanto existir divergência, manter fundos/allocations bloqueados. Não libertar valores por prova unilateral.
- Aplicar idempotência, referência única, anti-replay, reconciliação e separação de funções para aprovar/rejeitar/libertar.

## 2. Chat de negociação e comunidades
- Após aceitação do fornecedor, iniciar automaticamente a comunicação da negociação e incluir comprador, fornecedor, motorista quando atribuído e suporte quando escalado.
- A implementação de grupo não pode simular multi-party E2EE usando as três colunas legadas da conversa directa. A base actual e a cifra existente são essencialmente directas/pairwise.
- Antes de disponibilizar grupos E2EE, implementar protocolo MLS com gestão de membros, convites, remoção, rotação de chaves, dispositivos, recuperação e auditoria. Não usar criptografia experimental ou inventar um envelope de grupo.
- Comunidades/fóruns agrícolas: espaços públicos/privados, tópicos, moderação, denúncias, bloqueios, permissões e prevenção de spam; separar mensagens de comunidade de conversas financeiras.
- Chat: pré-visualização local segura de imagens, PDF e áudio; nunca executar HTML/SVG activo, scripts, macros ou binários.
- Áudio: gravar, parar, pré-visualizar, cancelar e enviar; validar duração, tamanho, formato real e limites do Storage; manter cifra ponta a ponta.

## 3. Configurações e perfis
- Mover documentos de carta de condução, veículos, dados bancários/beneficiários, segurança, idioma, notificações e preferências para uma área de Configurações.
- Perfil público fica focado em identidade/apresentação e informação pública necessária.
- Dados bancários e documentos privados nunca são expostos em perfil público; mostrar apenas estado de verificação e mascaramento.

## 4. Localização, entrega e liquidação
- O modal mostra localização da carga e histórico de percurso apenas aos participantes autorizados.
- A partilha inicia-se quando a carga é efectivamente entregue ao motorista/confirmada a recolha, com consentimento e permissões de localização; pára na entrega/conclusão ou cancelamento autorizado.
- Exibir última posição, hora, precisão e estado de sinal; distinguir localização actual de último ponto recebido.
- Após prova de entrega e confirmação de recepção pelo comprador, executar reconciliação e libertação idempotente das alocações existentes; fornecedor e motorista recebem apenas para beneficiários bancários verificados. Registar tudo no histórico.
- Não tratar GPS isolado como prova suficiente de entrega.

## 5. Avaliações
- Depois da conclusão elegível, comprador avalia separadamente fornecedor e motorista, escala 0–5.
- Uma avaliação por actor e por dimensão/compra; edição controlada, prevenção de auto-avaliação, moderação e cálculo de reputação com ponderação anti-abuso.
- Recomendações futuras usam avaliações verificadas e não apenas média bruta.

## 6. Partilha de produtos e atribuição
- URL pública canónica por produto com metadados Open Graph: imagem autorizada, preço actual, data de colheita e título; conteúdo escapado/sanitizado, sem HTML arbitrário.
- Tokens de partilha assinados e não confiáveis até validação server-side; atribuição de clique, sessão, registo e compra com janela definida e trilho auditável.
- Métricas: impressões verificáveis, cliques, visitantes únicos aproximados, visitantes autenticados/visitantes, registos atribuídos, conversões e receita atribuída.
- Não armazenar IP bruto. Para deduplicação, usar HMAC com segredo server-side e rotação/retensão definida; IP não identifica uma pessoa de forma fiável (NAT, VPN, IP dinâmico). Não usar fingerprinting invasivo.
- Rate limit, anti-bot, deduplicação, protecção contra replay, validação de origem e controlo de abuso; nunca aceitar contagens enviadas pelo browser como fonte de verdade.

## 7. Anúncios
- A base já possui `agrilink_ads` e `agrilink_ad_ratings`, mas a estrutura consultada é básica e não comprova tracking de impressões/cliques nem o formato solicitado.
- Criativo simples: logo, nome do anunciante, descrição curta, categoria/estatuto (cliente, parceiro ou tipo configurado), destino validado e indicação clara de publicidade.
- Toast/overlay discreto inspirado nas notificações, entrada suave pela esquerda ou direita, fundo translúcido, responsivo e com opção de fechar/ocultar.
- Frequência limitada, deduplicação de impressão, consentimento/preferências e métricas server-side; não interromper fluxos críticos.

## 8. Sistema visual e acessibilidade
- Design system consistente para cliente, fornecedor, motorista, admin e suporte.
- Animações/transições suaves e microinteracções; 3D apenas quando melhora hierarquia ou compreensão, sem penalizar performance.
- Sons discretos, configuráveis e apenas após gesto/consentimento do utilizador; respeito por `prefers-reduced-motion` e preferências de áudio.
- Truncagem com reticências, tooltips/expansão acessível, alturas proporcionais, layouts fluidos, foco visível, navegação por teclado e alvos tácteis adequados.
- Não usar animações que escondam estados financeiros ou acções irreversíveis.

## Estado desta consolidação
### Implementado nesta branch
- Aumentado o limite de anexos cifrados no cliente para 10 MiB; migration `20261216012706_increase_private_chat_attachment_limit.sql` mantém `chat-files` privado e permite 10,485,776 bytes.
- Gravação de áudio tornou-se mais resiliente: valida assinatura WebM/Opus, usa duração medida como fallback quando o browser não consegue ler metadados e limpa recursos de gravação; falta teste real em Chrome/Firefox/mobile.
- `/minhas-compras` tem separadores Realizadas, Pendentes e A aguardar, com contagens derivadas dos estados comerciais reais.
- Cada compra apresenta estados comercial, financeiro e logístico separados; detalhe em modal responsivo e deep-link `/pagamento/:purchaseId` reutiliza o mesmo modal.
- Criado `P2PDisputeEvidencePanel`: upload e pré-visualização privada de PDF/JPG/PNG/WebP, com limite 10 MiB e validação da assinatura do ficheiro no cliente.
- O comprador pode reafirmar a transferência e anexar extracto dentro do modal da compra quando existe disputa P2P associada.
- A abertura de disputa exige transferência já submetida, referência rastreável e payment intent compatível; não se abre uma disputa financeira sobre uma intenção de pagamento ainda não enviada.
- Após aceitação do fornecedor, o backend cria a conversa directa comprador-fornecedor e o modal disponibiliza o acesso a esse canal.
- Foi ensaiada a criação automática de conversas directas para motorista e suporte, mas os triggers foram removidos antes da conclusão porque o modelo actual não revoga acesso do interveniente anterior após reatribuição. Não deixar estes chats activos até existir controlo de membership/revogação e histórico de acesso.
- O beneficiário pode anexar o extracto/histórico da conta receptora na área P2P.
- Criada fila de suporte P2P com casos atribuíveis, possibilidade de agentes elegíveis assumirem casos não atribuídos, visualização das evidências e decisões administrativas.
- UI de reconciliação de crédito bancário e resolução da disputa: a decisão a favor do beneficiário fica bloqueada até à reconciliação independente.
- Criados testes SQL de contrato para RLS, bucket privado, permissões de RPC, fila de suporte e bloqueio de resolução sem reconciliação.

### Aplicado em Supabase produção
- `increase_private_chat_attachment_limit`: aplicada e verificada; bucket `chat-files` privado, limite 10,485,776 bytes.
- `20261216014326_p2p_dispute_evidence_and_support_assignment`: tabela privada de evidências, bucket `p2p-dispute-evidence`, RLS, RPCs de submissão/atribuição e leitura por intervenientes autorizados.
- `20261216014449_p2p_support_case_queue_and_agent_directory`: fila de casos e directório de agentes de suporte, ambos com autorização explícita.
- `20261216014611_require_independent_bank_reconciliation_for_p2p_dispute_resolution`: RPC de reconciliação de crédito em disputas e bloqueio da resolução a favor do beneficiário sem referência, evidência, montante e data de crédito bancário confirmados.
- `20261216014639_extend_p2p_support_queue_financial_review`: fila de suporte passou a devolver os dados mínimos de estado de reconciliação necessários à decisão administrativa.
- `20261216014907_allow_finance_reviewers_p2p_dispute_evidence` e `20261216014925_allow_finance_support_dispute_case_read`: permissões de leitura da evidência e do caso para revisores financeiros/suporte.
- `20261216015059_consolidate_p2p_dispute_read_policy` e `20261216015219_secure_p2p_dispute_evidence_actor_reads`: consolidação das políticas de leitura e correcção do caminho de autorização para evitar depender de SELECT indirecto a `p2p_orders` quando o actor é suporte atribuído.
- `20261216015454_create_buyer_supplier_chat_on_acceptance`: criação da conversa directa comprador-fornecedor na aceitação comercial.
- `20261216015632_auto_create_pairwise_chats_for_freight_and_support` foi seguida por `20261216015721_revoke_unrevocable_pairwise_commerce_chats`: os triggers de motorista/suporte foram retirados para impedir que um participante reatribuído continue a receber mensagens. A conversa comprador-fornecedor permanece activa; motorista/suporte aguardam membership revogável e MLS.
- `20261216015905_require_submitted_payment_before_p2p_dispute`: impede abertura de disputa antes de existir transferência submetida e rastreável.
- Testes SQL executados directamente em produção para os contratos acima devolveram sucesso (blocos `DO` concluídos sem excepções): isolamento de evidências, bucket privado, grants, fila, reconciliação, bloqueio de resolução, criação de conversa comprador-fornecedor, ausência de triggers de chats sem revogação e abertura de disputa só após submissão.
- As versões dos ficheiros de migration foram comparadas com o ledger do Supabase: todas as versões de 16/12/2026 aplicadas estão presentes no branch e não há migrations desse dia sem correspondência no ledger.
- Os avisos críticos de segurança do Supabase e os avisos relacionados com as políticas P2P foram verificados sem resultados críticos/relacionados após consolidação; outros avisos gerais preexistentes do projecto não foram alterados neste bloco.

### Ainda por implementar/validar
- Testes de compilação TypeScript, ESLint, Vitest e E2E autenticado da nova listagem/modal, upload, pré-visualização, fila, atribuição, reconciliação e resolução.
- Validar uploads reais com sessão autenticada e confirmar permissões cruzadas de comprador, beneficiário, agente atribuído e administrador financeiro; os testes SQL de contrato não substituem esta matriz.
- Executar CI completo (ESLint, TypeScript, Vitest, build, replay limpo) e E2E autenticado; não foi aberta PR porque isso pode disparar preview Vercel enquanto o limite de build permanece bloqueado.
- Testes reais com contas distintas de comprador, beneficiário, agente de suporte, admin financeiro e admin de suporte; ainda não foram simulados uploads reais nem tentativas negativas de acesso cruzado.
- A comunicação automática cria actualmente apenas o canal directo comprador-fornecedor após aceitação. Motorista e suporte aguardam mecanismo de membership/revogação por reatribuição; a conversa única de grupo E2EE depende de MLS, gestão de dispositivos/chaves e testes de remoção/rotação. Comunidades/fóruns agrícolas continuam pendentes.
- Centralização das configurações de perfil.
- Integração completa do acompanhamento GPS, início/paragem por evento de recolha/entrega e confirmação da liquidação no modal.
- Avaliações verificadas de fornecedor e motorista.
- Partilha pública segura, atribuição e métricas.
- Sistema de anúncios, frequência e métricas server-side.
- Revisão transversal de design system, responsividade, animações, acessibilidade e performance.
- Replay limpo de todas as migrations da branch e validação final de CI.
- Não foi feito merge nem deployment; check Vercel permanece sujeito ao rate limit anterior.

## Gate de publicação
Nenhum merge ou deployment foi autorizado por este documento. Só solicitar autorização de publicação depois de todos os itens acima estarem implementados, aplicados, testados e documentados.

## Actualização de execução — continuação 16/12/2026

### Aplicado em Supabase produção e alinhado no branch
- Migration `20261216105905_add_verified_purchase_reviews_share_and_ad_analytics`: avaliações de compras, eventos de partilha, eventos de publicidade e RPCs de registo/consulta.
- Migration `20261216110614_require_buyer_confirmed_delivery_before_purchase_review`: bloqueia avaliações até pagamento confirmado, entrega com handover, pickup, confirmação do motorista, confirmação do comprador e evidência de entrega.
- Migration `20261216110700_attribute_share_conversions_to_verified_visits`: exige visita/clique do mesmo token pseudónimo nos últimos 30 dias e idempotência por compra para atribuir conversão.
- Migration `20261216110825_enforce_gps_after_handover_until_delivery`: localização em tempo real apenas após handover e pickup confirmados e até à confirmação de entrega; sincronização offline só aceita amostras capturadas dentro da janela de transporte.
- Migration `20261216110909_add_scheduled_agrilink_ad_display_controls`: categoria, posição, público, período e política RLS de anúncios activos programados.
- Migration `20261216111244_align_analytics_admin_authorization`: consultas analíticas usam o predicado canónico `is_agrilink_admin()`.
- Tipos TypeScript regenerados a partir do Supabase após as alterações de schema.

### Frontend implementado no branch
- Rota privada `/configuracoes` centraliza dados bancários, veículos, recibos financeiros e carta de condução; o perfil deixou de mostrar os blocos privados e o formulário de carta.
- Modal de compras apresenta avaliação do fornecedor e motorista após confirmação de recebimento.
- Perfil público apresenta reputação agregada baseada apenas em avaliações de compras verificadas.
- Página pública do produto regista visitas, permite partilha nativa/cópia e define metadados Open Graph/Twitter no cliente.
- Modal de compra apresenta localização apenas durante a janela válida de transporte e deixa de actualizar a posição após entrega.
- Toast de anúncios minimalista com logo, categoria, imagem, nome, descrição, posição lateral, segmentação e métricas.
- Gestão administrativa em `/admindashboard/publicidade`, com campanhas criadas em pausa, activação/pausa, calendário, categoria, público e métricas.
- Documentos de carta validam MIME, tamanho e assinatura binária antes do upload privado.

### Testes SQL executados em produção
- `marketplace_purchase_reviews.test.sql`
- `freight_gps_lifecycle_gates.test.sql`
- `commerce_analytics_admin_access.test.sql`
- `agrilink_ad_display_controls.test.sql`
- Verificações adicionais de tabelas, RLS, privilégios e presença dos gates das RPCs concluíram sem excepções.

### Limitações e validações ainda abertas
- Não foi possível executar `npm ci`, ESLint, TypeScript, Vitest, build, replay limpo ou E2E autenticado nesta sessão; o acesso ao código é remoto via GitHub e não existe checkout local validado.
- Open Graph é actualizado no browser; ainda falta endpoint/server rendering de metadados para crawlers sociais que não executam JavaScript.
- A reputação é apresentada no perfil público; ainda falta incorporar os sinais na ordenação/ranking do motor de recomendações.
- Métricas de visitante são aproximações pseudónimas por token aleatório, deduplicadas por dia; não são pessoas únicas verificadas e ainda necessitam de rate limiting/anti-bot server-side.
- A gestão de anúncios está criada, mas falta E2E com administrador autorizado e campanha real; não foram criadas campanhas fictícias.
- GPS foi endurecido no backend e no acompanhamento do comprador; falta E2E autenticado no dispositivo do motorista para permissão GPS, início de captura, perda de rede, sincronização offline e paragem real.
- Sons configuráveis, revisão integral de animações/performance/acessibilidade e E2E cross-role continuam por validar.
- MLS, gestão de dispositivos/rotação/revogação de chaves, chats de grupo seguros e comunidades/fóruns agrícolas continuam bloqueados até implementação criptográfica real.

### Gate
Sem PR, merge ou deploy Vercel nesta branch. Não considerar a consolidação pronta para produção web até concluir testes locais, E2E e as limitações acima.

- Métricas de partilha do produto também são apresentadas ao proprietário na própria página pública do produto; acesso aos dados é validado pela RPC do backend.
