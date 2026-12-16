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
- Aumentado o limite de anexos cifrados no cliente para 10 MiB.
- Teste unitário actualizado para o novo limite.
- Migration `20261216020000_increase_private_chat_attachment_limit.sql` criada para manter o bucket privado e permitir 10 MiB + tag AES-GCM.
- `/minhas-compras` passou a ter os separadores Realizadas, Pendentes e A aguardar, com contagens derivadas dos estados comerciais reais.
- Cada compra apresenta os estados comercial, financeiro e logístico em indicadores separados.
- O detalhe da compra abre num modal responsivo com scroll interno; `/pagamento/:purchaseId` abre o mesmo modal por deep-link e selecciona automaticamente o separador correspondente ao estado da compra.

### Aplicado em Supabase produção
- `increase_private_chat_attachment_limit`: aplicada e verificada; bucket `chat-files` permanece privado e passou a aceitar 10,485,776 bytes.

### Ainda por implementar/validar
- Testes automatizados e E2E autenticado da nova listagem/modal, incluindo deep-link, fecho, navegação por teclado, mobile e estados sem dados.
- Chat automático de negociação; grupos MLS e comunidades.
- Completar a divergência P2P: a produção já tem `p2p_disputes`, `open_p2p_dispute`, `p2p_transaction_events` e prova do comprador em `p2p-payment-proofs`; ainda faltam upload de extrato do beneficiário no contexto da disputa, reafirmação de evidência pelo comprador, atribuição de agente/equipa de suporte e auditoria de atribuição/resolução.
- Centralização das configurações de perfil.
- Endurecimento do início/paragem de GPS e confirmação de liquidação no modal.
- Avaliações de fornecedor e motorista.
- Partilha pública segura, atribuição e métricas.
- Sistema de anúncios e gestão de frequência.
- Revisão transversal de design system, responsividade, animações, acessibilidade e performance.
- Testes automatizados, replay limpo e validação autenticada de cada fluxo acima.

## Gate de publicação
Nenhum merge ou deployment foi autorizado por este documento. Só solicitar autorização de publicação depois de todos os itens acima estarem implementados, aplicados, testados e documentados.