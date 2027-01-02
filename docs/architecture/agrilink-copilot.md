# AgriLink Copilot — arquitectura funcional e de segurança

**Estado:** proposta técnica para implementação incremental; não representa funcionalidade já disponível em produção.
**Objectivo:** disponibilizar um assistente contextual integrado na experiência AgriLink, capaz de orientar e executar tarefas autorizadas para cada perfil.

## Princípios
1. O Copilot é uma interface de assistência e execução, não uma identidade com privilégios próprios.
2. Cada acção é executada no backend com a sessão, identidade, papel e permissões reais do utilizador. Nunca confiar em papel, IDs ou permissões enviados apenas pelo browser.
3. O modelo interpreta pedidos e propõe planos; regras de negócio, validações, autorização, limites e transições de estado são determinísticos no backend.
4. Cada execução é rastreável por task_id, utilizador, ferramenta, parâmetros normalizados, resultado, versão de política e correlação de eventos. Não registar segredos nem conteúdo privado desnecessário.
5. Operações de elevado impacto (pagamentos, beneficiários, KYC, titularidade, libertação de fundos e acções administrativas) exigem autorização forte e confirmação explícita quando aplicável. A automação elimina trabalho rotineiro, não controlos legais ou financeiros.
6. O Copilot não contorna RLS, não chama RPCs privilegiadas directamente, não eleva permissões e não declara uma operação concluída sem confirmação do backend.
7. A experiência deve funcionar em desktop e mobile, em português claro, integrada no branding actual e sem bloquear os fluxos normais.

## Perfis e tarefas iniciais
- Comprador: procurar produtos, comparar ofertas, preparar pré-encomendas, acompanhar transporte/pagamento/entrega, explicar estados e preparar avaliações.
- Fornecedor: preparar/publicar produtos, consultar stock, responder a pré-encomendas e acompanhar transporte e entregas.
- Motorista: consultar cargas elegíveis, organizar disponibilidade, preparar propostas e acompanhar recolha/entrega.
- Administrador: consultar indicadores e filas permitidas, explicar alertas e preparar análises; acções privilegiadas mantêm o modelo de autorização existente.
- Todos: ajuda contextual, pesquisa documental, explicação de erros, navegação guiada e estado das próprias tarefas.

## Arquitectura proposta
1. UI Copilot: launcher global e contextual, histórico do próprio utilizador, estado de execução e acções sugeridas.
2. Gateway autenticado: Edge Function com JWT verificado; obtém identidade da sessão e carrega permissões de fontes autoritativas.
3. Planner: converte linguagem natural num plano estruturado limitado a ferramentas registadas. Não executa SQL arbitrário.
4. Tool registry: ferramentas tipadas com schemas, pré-condições, autorização, idempotência, limites e classificação de risco.
5. Policy engine: reutiliza agent_task_policies e políticas de domínio; falha fechado se política/ferramenta não existir.
6. Executor: invoca serviços/RPCs existentes, valida resultado e regista eventos. Acções repetíveis usam idempotency keys.
7. Context retrieval: apenas dados que o utilizador pode consultar, respeitando RLS e ownership.
8. Observabilidade: métricas de sucesso, falhas, latência, retries e escalonamentos, sem plaintext sensível.

## Contrato de execução
Cada ferramenta declara name, input_schema, risk_level, required_permissions, preconditions, idempotency_strategy, timeout, audit_event e result_schema.
Estados: received, planning, awaiting_user_confirmation, executing, succeeded, failed, needs_attention e cancelled.
O resultado só é succeeded quando o serviço de domínio confirma a alteração persistida. Timeouts após operações externas exigem reconciliação antes de repetir.

## Segurança, privacidade e autonomia
- Bloquear prompt injection em descrições de produtos, mensagens, anexos, documentos e conteúdo externo.
- Separar instruções, contexto recuperado e conteúdo do utilizador; conteúdo recuperado é dado não confiável.
- Nunca expor service-role, tokens, chaves privadas ou credenciais de pagamento ao modelo/browser.
- Limitar ferramentas e campos por papel; verificar ownership e membership no backend em cada chamada.
- Não descifrar mensagens E2EE no servidor. O chat e o Copilot têm fronteiras de privacidade distintas.
- Retenção mínima de prompts/resultados, eliminação e mascaramento de dados pessoais.
- Rate limits, quotas, circuit breakers e fallback sem IA para tarefas essenciais.

## Sequência de implementação
1. UX global e gateway autenticado somente leitura (FAQ, navegação, estado de encomendas próprias).
2. Registo de ferramentas e política central; testes negativos de autorização e prompt injection.
3. Acções de baixo risco e reversíveis com idempotência.
4. Planeamento multi-etapas e coordenação com o orquestrador de agentes.
5. Acções de maior impacto apenas após integrações autoritativas, reconciliação e testes de segurança.
6. Avaliação contínua com casos anonimizados, métricas de qualidade e regressão.

## Critérios de aceitação
- Comprador não consulta encomendas alheias nem invoca ferramentas de fornecedor/motorista.
- O modelo não força ferramentas fora do catálogo nem eleva permissões.
- Repetir pedidos não duplica encomendas, pagamentos ou notificações.
- Falhas/timeouts são apresentados honestamente e reconciliados antes de retry.
- O Copilot não bloqueia fluxos essenciais quando a IA está indisponível.
- Cada acção apresenta estado confirmado pela API; auditoria não contém segredos nem plaintext E2EE.