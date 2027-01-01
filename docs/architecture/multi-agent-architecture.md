# Arquitetura Multiagente AgriLink

**Estado:** proposta de arquitetura; ainda não implementada em produção  
**Data da auditoria inicial:** 2026-10-14  
**Repositório base:** `TheRuralTeam/agrilinks`

## Objectivo

Coordenar agricultores/fornecedores, compradores, motoristas, agentes humanos e administradores através de workflows rastreáveis. Os agentes de IA apoiam tarefas específicas; não substituem a autorização de negócio nem escrevem diretamente nas tabelas operacionais.

## Princípios não negociáveis

1. **PostgreSQL é a fonte de verdade.** Um agente nunca inventa disponibilidade, preços, pagamentos, localização ou estado de uma encomenda.
2. **Identidade humana separada da identidade do agente.** `user_type = agente` representa um agente humano; agentes de software são capacidades internas registadas no código e nos workflows.
3. **Autorização no servidor.** A interface pode esconder ações, mas toda a ação é novamente validada no backend. Nunca confiar apenas no papel enviado pelo cliente.
4. **Mínimo privilégio.** Tabelas de orquestração não recebem políticas abertas para `anon` ou `authenticated`; a leitura do centro de operações é feita por endpoints que aplicam autorização e filtragem por entidade.
5. **Autonomia limitada por política.** Leituras, classificação, resumos, deteção de dados em falta e preparação de propostas podem ser automatizados. Alterar stock, aceitar encomendas/cargas, aprovar preços, confirmar pagamentos, alterar permissões, suspender contas ou executar operações financeiras requer uma regra determinística e, quando aplicável, aprovação humana.
6. **Idempotência e concorrência.** Eventos e tarefas têm chaves de idempotência, transições de estado validadas e bloqueios transacionais quando necessário.
7. **Auditoria imutável por append.** Registar autor, agente, ação, entidade, resultado, motivo, timestamp e correlação do workflow; não guardar tokens, segredos ou conteúdo pessoal desnecessário.
8. **Sem execução livre de SQL por LLM.** Os agentes chamam ferramentas de negócio explicitamente autorizadas com schemas validados.
9. **Falhas seguras.** Timeout, resposta inválida ou indisponibilidade de IA devem deixar a operação em estado recuperável, nunca marcar uma encomenda como concluída.
10. **Compatibilidade retroativa.** Não substituir os workflows existentes de sourcing, pré-compra, pagamentos, faturas proforma e GPS; integrar através de eventos e funções bem definidas.

## Estado implementado — 2027-01-01

A implementação actual já dispõe de `agent_tasks`, `agent_events`, `agent_approvals`, submissão idempotente, claim com lease e worker consultivo. A migration `20270101010000_add_central_agent_task_policies.sql` acrescenta o catálogo central de políticas por tipo de tarefa.

**Política inicial deliberadamente conservadora:**
- Todos os tipos existentes ficam explicitamente allowlisted.
- Os modos aceites são apenas `observe` e `suggest`.
- A execução autónoma de efeitos permanece desactivada (`auto_execute_enabled = false`).
- O risco máximo é baixo, excepto rascunhos de notificação, limitados a médio.
- Efeitos laterais exigem um workflow de aprovação separado.
- O worker consulta a política central antes de processar cada tarefa e termina com erro auditado quando a política não autoriza a execução.

Esta camada não activa ainda agentes de visão computacional, OCR, biometria ou execução autónoma. Também não altera os fluxos de pagamentos, identidade, stock ou logística. A tabela é interna e só o papel `service_role` pode consultá-la; a RPC de leitura também é exclusiva desse papel.

A activação futura de `execute_low_risk` exige: agente especializado implementado, schema de entrada/saída validado, testes de abuso e concorrência, medição de precisão, workflow de aprovação operacional e revisão explícita da política. Nunca habilitar a execução apenas por aumentar um score de confiança.

## Ciclo de aprovação humana — implementação inicial

A migration `20270101020000_complete_agent_human_approval_decisions.sql` acrescenta:
- `request_agent_approval`: apenas `service_role`, valida a lease do worker, cria uma aprovação pendente e move a tarefa para `waiting_approval`.
- `list_pending_agent_approvals`: apenas administradores com `manage_users` ou root admin; devolve apenas propostas pendentes associadas a tarefas em espera.
- `review_agent_approval`: exige administrador, motivo obrigatório e revisor diferente do requerente; regista aprovação, rejeição ou expiração e escreve evento auditável.
- Índice parcial impede duas aprovações pendentes para a mesma acção/tarefa.

A página `/admindashboard/agentes/aprovacoes` apresenta a fila e permite aprovar/rejeitar com motivo. A aprovação é deliberadamente apenas um veredicto humano: a tarefa permanece em `waiting_approval` até existir um executor específico, testado e autorizado para aquela acção. Rejeição e expiração encerram a tarefa como `failed`. Nenhuma decisão de aprovação executa código, publica produtos, activa beneficiários ou movimenta dinheiro.

**Lacuna confirmada na auditoria de código da branch:** o worker `agent-orchestrator-worker` continua a executar exclusivamente `buildConsultativeResult` e a terminar a tarefa como `completed`. Não existe ainda chamada a `request_agent_approval` no caminho de processamento, nem um executor de continuação após aprovação. Portanto, a página e as RPCs implementam o registo/revisão de aprovações, mas ainda não constituem um ciclo operacional ligado a propostas reais do worker. Não enviar propostas de efeitos laterais ao worker nem afirmar que a aprovação está integrada até existir um chamador real e testes de ponta a ponta.

**Próxima implementação segura:**
1. Definir um contrato de proposta tipado e uma allowlist de acções; nunca aceitar SQL, nomes de funções ou payloads executáveis arbitrários fornecidos pelo modelo.
2. O worker cria o registo de aprovação apenas para uma acção allowlisted e termina em `waiting_approval`; nunca executa a acção no mesmo caminho.
3. Após aprovação, um executor dedicado volta a validar estado, permissões, entidade, expiração, versão da política e idempotência; a aprovação não é autorização permanente.
4. Começar por uma acção interna reversível e sem efeito financeiro. KYC, pagamentos, stock, publicação e logística continuam sob decisões humanas e RPCs de negócio existentes.
5. Testar submissão duplicada, worker concorrente, lease expirada, aprovação pelo requerente, aprovação expirada, alteração da entidade após aprovação, replays e falha do executor.

## Componentes propostos

### 1. Orquestrador

Recebe um objetivo de negócio, verifica o contexto autorizado, cria tarefas com dependências, encaminha para agentes especializados e acompanha os resultados. Não possui poder de negócio implícito: cada ferramenta tem a sua própria autorização.

### 2. Catálogo de capacidades

Definições versionadas no código: nome, descrição, entradas/saídas validadas, permissões necessárias, nível de risco, timeout, limites de custo e ações permitidas. Não permitir que utilizadores criem prompts executáveis ou atribuam permissões a agentes.

### 3. Motor de workflows

Estados propostos para tarefas: `queued`, `running`, `waiting_approval`, `completed`, `failed`, `cancelled`. Requer tentativas limitadas, `available_at`, lease/timeout, chave de idempotência, `correlation_id` e registo de transições.

### 4. Camada de política e aprovação

- **Baixo risco:** consultas autorizadas, resumos, deteção de campos em falta, classificação, criação de rascunhos e notificações operacionais permitidas.
- **Risco moderado:** criação de tarefas internas, pedido de confirmação ao utilizador e preparação de propostas; limites definidos por regra.
- **Alto risco:** dinheiro, pagamentos, stock reservado, publicação/remoção, aceitação de encomenda/carga, preço final de frete, documentos legais, verificação de identidade, permissões e suspensão de contas. Exigir função de negócio existente e/ou aprovação explícita.

### 5. Pontes de entidades

Cada workflow tem um identificador de correlação e liga referências tipadas para `product`, `sourcing_request`, `pre_order`, `freight_load`, `proforma_invoice` e `user`. Só guardar os IDs necessários; verificar a relação entre cada participante e a entidade antes de revelar dados.

### 6. Centro de Operações Multiagente

Adicionar uma secção ao painel administrativo existente, protegida por `view_analytics` para observação e permissões específicas para cada ação. Mostrar:
- tarefas pendentes, em execução, bloqueadas e falhadas;
- workflow e entidades relacionados;
- razão da recomendação e evidências consultadas;
- ações aguardando aprovação;
- tentativas, duração e erros sanitizados;
- histórico de eventos e responsável humano.

Não mostrar cadeia de pensamento privada do modelo; mostrar explicações concisas, evidências, política aplicada e resultado verificável.

## Modelo de dados proposto (apenas após reconciliação de migrações)

- `agent_tasks`: tarefas e estado, tipo de tarefa allowlisted, requerente, entidade/correlação, payload mínimo validado, resultado sanitizado, tentativas e timestamps.
- `agent_events`: eventos append-only com `task_id`, `correlation_id`, ator humano/agente/sistema, tipo, entidade, resultado e metadata minimizada.
- `agent_approvals`: ação proposta, política, requerente, revisor, decisão, motivo e timestamps.
- Opcionalmente, uma tabela de outbox para publicação fiável de eventos, apenas se a infraestrutura existente não cobrir o requisito.

Não criar uma tabela de agentes que permita configurar livremente prompts, permissões ou acesso à base de dados. O catálogo de capacidades começa versionado no código.

## Plano de implementação

### Fase 0 — auditoria e reconciliação (obrigatória)
1. Comparar migrações versionadas no Git com o histórico remoto e validar por nome/conteúdo quais foram aplicadas.
2. Comparar esquema remoto com `src/integrations/supabase/types.ts` e as migrations existentes.
3. Rever funções `SECURITY DEFINER`, `search_path`, grants de execução e políticas RLS nas entidades operacionais.
4. Definir matriz de permissões por entidade e por ação.
5. Registar a baseline de CI e os bugs operacionais existentes; não misturar correções de logística/pagamentos com a fundação de agentes.

### Fase 1 — núcleo mínimo
1. Adicionar migração aditiva e reversível para tarefas/eventos/aprovações, após concluir a fase 0.
2. Manter as tabelas internas inacessíveis diretamente aos clientes; usar Edge Functions autenticadas e endpoints com autorização.
3. Implementar catálogo de capacidades, schema validation, idempotência e logging.
4. Criar testes de permissões, isolamento entre utilizadores, duplicação de eventos e transições inválidas.

### Fase 2 — centro de operações em modo de observação
1. Adicionar rota lazy-loaded ao painel administrativo atual.
2. Mostrar métricas e tarefas sem permitir ações de risco elevado.
3. Testar com dados sintéticos e uma conta de teste antes de habilitar dados reais.

### Fase 3 — primeiro workflow ponta a ponta
Começar com um workflow de sourcing: pedido existente → verificar campos → encontrar ofertas existentes → preparar resumo/proposta → pedir confirmação humana. Não alterar stock, preço, pedido nem pagamento autonomamente.

### Fase 4 — pontes de logística e execução limitada
Integrar eventos existentes de aceitação, recolha, GPS e entrega. Só avançar estado através das RPCs de negócio já autorizadas; localização apenas com consentimento e durante a operação.

### Fase 5 — expansão
Suporte, agentes de campo, reconciliação financeira assistida e inteligência de mercado com métricas de qualidade, custo, latência e falsos alertas.

## Critérios de aceitação

- Nenhuma regressão nos fluxos atuais de sourcing, pré-compra, proforma, pagamentos e GPS.
- Todas as ações sensíveis são autorizadas no servidor e auditadas.
- Um utilizador nunca consulta tarefas, mensagens ou dados de outro utilizador sem uma relação autorizada.
- Repetir um evento não duplica efeitos.
- Falhas de IA não alteram estados de negócio.
- CI: lint, type-check estrito, testes, build e revisão das migrations.
- Migrações testadas numa branch/base de desenvolvimento antes de qualquer aplicação em produção.
