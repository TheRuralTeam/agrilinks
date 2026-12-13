# Auditoria do ciclo comercial, negociação, transporte e entrega — 2026-12-13

## Estado e âmbito

- Branch de auditoria: `audit/marketplace-lifecycle-20261213`.
- Base auditada: `main` no commit `b9676e7de07edc13a761310aaff8f35217aff59a`.
- Esta é uma auditoria estática do código e das migrations versionadas. **Não representa uma nova consulta ao catálogo da base de dados de produção**, nem prova de execução E2E.
- Nenhuma migration foi aplicada, nenhum dado financeiro foi criado/alterado e nenhum deployment foi iniciado.
- O PR #129 (modernização E2EE do chat) permanece independente, aberto e em Draft. Não é condição para misturar alterações comerciais/logísticas nesta branch.

## Resumo executivo

A plataforma já possui uma base funcional relevante: pré-compras, aceitação do fornecedor, criação automática de carga, validação de veículos e cartas, cálculo/validação de rota, negociação de preço com aprovação de comprador e fornecedor, localização do motorista, evidência de entrega, confirmação do comprador, checkout com snapshot financeiro, reconciliação bancária independente e libertação administrativa das alocações.

O principal problema não é ausência total de funcionalidades. É que o modelo atual trata essencialmente **uma pré-compra como uma carga e uma carga como uma única proposta de motorista**, enquanto o fluxo pretendido exige propostas concorrentes, potencialmente várias encomendas/paragens numa operação de transporte e prova/recibo individual por encomenda. Há ainda limitações de auditoria histórica e o QR atual não é um desafio de confirmação de entrega de utilização única.

Por isso, não se deve começar por acrescentar componentes visuais isolados. Primeiro é necessário normalizar as entidades e as invariantes transacionais no backend; depois ligar os ecrãs e só então certificar o fluxo completo.

## 1. O que já existe

### 1.1 Pré-compra e aceitação do fornecedor

- `pre_orders` é a entidade comercial usada pelo comprador e pelo fornecedor.
- A página `src/pages/MyPurchases.tsx` carrega as pré-compras do comprador, produtos, cargas relacionadas e evidência de entrega.
- A página `src/pages/SupplierOrders.tsx` carrega as pré-compras dos produtos do fornecedor e permite responder com aceitação/recusa.
- A migration `20261013113000_allow_pre_order_acceptance_without_gps_route.sql` cria automaticamente uma linha em `freight_loads` quando a pré-compra passa a `accepted`. A aceitação comercial não exige que a rota GPS já esteja completa; a rota é confirmada numa etapa posterior.
- A criação automática usa `ON CONFLICT (pre_order_id) ... DO NOTHING`, em coerência com o índice único atual por pré-compra.

### 1.2 Transporte e propostas

- `freight_loads` contém os dados de origem/destino, produto, peso, comprador, fornecedor, motorista, estado e dados de rota.
- Existe índice único parcial `freight_loads_pre_order_id_uidx` em `pre_order_id`, pelo que o modelo atual admite no máximo uma carga associada a cada pré-compra.
- A proposta atual é guardada diretamente na própria linha de `freight_loads`, através de campos como `driver_id`, `driver_offered_price`, `driver_price_method` e `driver_quote_status`.
- A RPC `submit_freight_quote` bloqueia a linha da carga (`FOR UPDATE`) e, ao submeter a proposta, atribui imediatamente `driver_id`, muda o estado da carga e grava o preço proposto. Assim, a primeira proposta ocupa a carga; não existe uma coleção independente de propostas concorrentes para comparação.
- A migration de negociação tripartida mantém flags `buyer_quote_approved` e `supplier_quote_approved` na carga. A aprovação é, portanto, sobre a única proposta guardada na carga.
- Há controlos relevantes que devem ser preservados: identidade e verificação do motorista, carta válida, veículo ativo, capacidade, condições de segurança, manutenção, inspeção, seguro, disponibilidade declarada e validação das coordenadas/rota.

### 1.3 Recolha, GPS e evidência

- Existem eventos e localização associados à carga, incluindo `freight_load_events`, `freight_load_locations` e histórico de localização.
- O fluxo de entrega já exige confirmação de passagem pelo fornecedor/motorista e evidência do motorista.
- `freight_delivery_evidence` tem uma restrição `UNIQUE(freight_load_id)`: uma evidência por carga, não uma evidência independente por encomenda/paragem.
- A submissão de evidência exige motorista atribuído, carga em trânsito, fotografia e assinatura carregadas, coordenadas GPS e paths vinculados à carga e ao motorista.
- A conclusão da pré-compra é separada da ação do motorista: a confirmação do motorista não equivale à aceitação do comprador.
- A função de conclusão exige carga entregue, motorista atribuído, handover do fornecedor, recolha confirmada, entrega confirmada, evidência válida e pré-compra paga; só depois da confirmação do comprador a pré-compra pode passar a concluída.

### 1.4 QR atual

- A migration `20261007070000_freight_load_qr_access_and_pdf.sql` cria `freight_loads.qr_token`, preenche-o com um UUID aleatório, torna-o obrigatório e único.
- A RPC `get_freight_load_qr_details(text)` usa esse token para consultar detalhes da carga, depois de autenticar e verificar se o utilizador é participante ou administrador.
- Este token é persistente e serve para consulta de detalhes. **Não é** um código temporário de confirmação de recebimento: não há, nesta implementação, expiração, hash de challenge, limite de tentativas nem consumo single-use.

### 1.5 Pagamento e controlo financeiro

- O checkout `create_authorized_recipient_payment_intent` exige pré-compra aceite, pagamento ainda não iniciado, proposta de frete aprovada pelo motorista/comprador/fornecedor, termos financeiros existentes e beneficiário ativo/verificado com custódia AgriLink ou parceiro licenciado e verificação por pessoa diferente do criador.
- O intent guarda snapshot financeiro imutável com comprador, fornecedor, motorista, pré-compra, carga, produto, frete, comissões, montantes líquidos, moeda e snapshot do beneficiário.
- A arquitetura financeira existente separa intenção de pagamento, comprovativo, reconciliação independente e libertação administrativa. O comprovativo do comprador não deve ser interpretado como crédito bancário confirmado.
- A RPC administrativa de libertação valida reconciliação, entrega e correspondência das três alocações (fornecedor, motorista e comissão da plataforma), com auditoria e idempotência.
- O desenho atual é por pré-compra/carga. Ao introduzir transporte agrupado, o snapshot e as alocações têm de continuar individualizados por encomenda; não se pode somar ou misturar dinheiro de compradores diferentes numa única liquidação indiferenciada.

### 1.6 Histórico

- Existe `order_transaction_events`, com referências a pré-compra, encomenda e carga, tipo de evento, estado anterior/novo, ator, metadata e data.
- As FKs para `pre_orders`, `orders` e `freight_loads` usam `ON DELETE CASCADE`. Isso permite que a remoção da entidade principal apague também eventos históricos, o que é inadequado para um ledger/auditoria durável.
- Os triggers atuais usam ramificações `ELSIF` para detetar alterações de estado e pagamento. Se ambos mudarem na mesma operação, apenas o primeiro ramo é registado. O mesmo padrão aparece na lógica de eventos de encomenda/carga para estado versus atribuição de motorista.
- A leitura do histórico deve continuar limitada aos participantes autorizados e administradores; o objetivo é reforçar a imutabilidade, não abrir o ledger.

## 2. Lacunas confirmadas face ao fluxo pretendido

| Requisito | Situação observada no código | Consequência |
|---|---|---|
| Mais de três motoristas podem propor para a mesma entrega | A proposta fica em colunas de `freight_loads` e atribui imediatamente o motorista | Não é possível comparar propostas concorrentes |
| Comprador escolhe uma única proposta entre várias | Não existe entidade independente de proposta com estado próprio | A unicidade não pode ser aplicada sobre propostas concorrentes |
| Uma carga agrupa várias encomendas/compradores | Uma carga tem `pre_order_id` único e a migration cria uma carga por pré-compra | Não há relação carga–várias encomendas nem paragens independentes |
| Evidência e recebimento por encomenda/paragem | Evidência é única por `freight_load_id` | Não permite prova individual em entregas múltiplas |
| QR/código temporário para confirmar recebimento | Token atual é persistente e de consulta | Não protege confirmação single-use |
| Histórico completo de todos os estados/eventos | Trigger com `ELSIF`; FKs com cascade | Eventos podem faltar ou desaparecer com remoções |
| Timeline compartilhada para comprador, fornecedor e motorista | Existem históricos de pré-compra/carga e chat direto, mas não foi comprovada uma timeline de negociação agregada com participantes e eventos | A interface pode apresentar uma visão incompleta ou fragmentada |
| Histórico do motorista associado à negociação | O motorista surge em carga/eventos, mas não foi confirmada uma consulta unificada no histórico do motorista | A experiência pode divergir por perfil |

## 3. Modelo de domínio pretendido (proposta, ainda não implementada)

Os nomes abaixo são nomes de trabalho para a arquitetura. **Não se afirma que estas tabelas já existam.** Antes de criar migrations, comparar com o catálogo real, migrations completas, tipos gerados e dados existentes.

1. **Negociação** — entidade agregadora vinculada à pré-compra/encomenda, com participantes, estado comercial e referências aos eventos. Pode ser materializada ou derivada se uma entidade persistente adicional não trouxer valor.
2. **Propostas de transporte** — entidade independente por motorista/carga, com preço, método, veículo, rota, validade, estado (submetida, retirada, rejeitada, aceite, expirada), timestamps e ator. A aceitação deve ser atómica no servidor, com índice/constraint que impeça duas propostas aceites para o mesmo pedido de transporte.
3. **Atribuição** — só ocorre depois da escolha da proposta; não atribuir o motorista no momento em que submete uma proposta.
4. **Transporte agrupado** — relação explícita entre uma operação de transporte e várias encomendas; cada encomenda mantém o seu comprador, fornecedor, valor, pagamento e estado comercial. Uma operação pode conter várias paragens ordenadas.
5. **Paragens e entregas** — cada paragem identifica a encomenda/recetor e tem estados, localização, timestamps, evidência e confirmação próprios. Entrega parcial conclui apenas a encomenda correspondente.
6. **Confirmação QR/código** — challenge separado do token de consulta da carga, com segredo aleatório de alta entropia, hash persistido, prazo curto, limite de tentativas, single-use, vínculo a encomenda/paragem, comprador e entrega. A validação deve ser uma RPC transacional e idempotente. Nunca guardar o código em texto simples no banco.
7. **Ledger de eventos** — eventos append-only com referências estáveis, sem cascatas destrutivas; registar separadamente alterações simultâneas de estado comercial, financeiro e logístico.
8. **Timeline** — projeção de leitura que combina eventos autorizados da negociação, proposta, pagamento, transporte, evidência e recibo. A timeline não é fonte de verdade; as tabelas transacionais e os eventos auditáveis são.
9. **Offline** — eventos do dispositivo devem ter UUID/idempotency key, timestamp do dispositivo e timestamp de receção do servidor. A sincronização nunca pode reverter estado confirmado nem duplicar evidência, pagamento ou entrega.

## 4. Invariantes que não podem ser violadas

- **Comercial:** aceitar uma pré-compra não significa que esteja paga ou entregue. Recusar/cancelar não apaga histórico.
- **Propostas:** vários motoristas podem concorrer; no máximo uma proposta aceite por pedido de transporte; a atribuição do motorista decorre dessa aceitação no servidor.
- **Financeiro:** comprovativo submetido não é crédito confirmado. Só reconciliação independente valida entrada de fundos. Nenhuma aprovação comercial ou evento logístico liberta dinheiro por si só.
- **Logística:** recolha, trânsito, evidência, entrega pelo motorista e recebimento pelo comprador são eventos distintos.
- **Entrega agrupada:** a confirmação de uma paragem não conclui as restantes; cada encomenda tem evidência, recibo e estado financeiro próprios.
- **P2P:** utilizador verificado não é automaticamente beneficiário autorizado. Só beneficiários AgriLink/parceiro licenciado, com custódia validada e revisão independente, podem ser usados.
- **Idempotência:** reenvios, callbacks duplicados, perda de rede e retries não criam pagamentos, propostas aceites, recibos ou eventos duplicados.
- **Privacidade:** dados bancários e documentos privados não podem ser expostos em queries públicas, logs ou metadata do cliente.
- **Auditoria:** operações críticas não apagam o rasto histórico; correções são eventos compensatórios, não reescrita silenciosa.

## 5. Sequência de implementação

### Fase A — auditoria e segurança do modelo
- [x] Confirmar no código versionado o índice único carga–pré-compra e o modelo de proposta embutido em `freight_loads`.
- [x] Confirmar evidência única por carga e semântica do QR persistente.
- [x] Identificar o ledger de eventos e os riscos de `ELSIF`/cascade.
- [x] Consultar o catálogo remoto read-only e confirmar índices, FKs, triggers, grants e policies.
- [x] Identificar a RPC legada `submit_freight_quote` de 5 parâmetros ainda executável por `authenticated`.
- [ ] Reconciliar o ledger remoto com os ficheiros versionados e validar a remoção da RPC legada em clone isolado.
- [ ] Inventariar integralmente RLS, grants, RPCs, triggers, índices e dependências das páginas envolvidas.

**Bloqueio P0:** a migration `20261206120000_notify_drivers_using_registered_vehicle_capacity.sql` existe no repositório, mas não consta do ledger remoto; a função antiga de 5 parâmetros continua presente e executável. Ver [auditoria do catálogo remoto](./MARKETPLACE_LIFECYCLE_PRODUCTION_CATALOG_AUDIT_2026-12-13.md). Não avançar para certificação do transporte até este bloqueio ser resolvido e testado.

### Fase B — propostas concorrentes
- [ ] Criar modelo independente de propostas, depois de definir a relação correta entre pedido e operação de transporte.
- [ ] Mover atribuição do motorista para a aceitação atómica da proposta.
- [ ] Impor no banco a aceitação única e testar concorrência (dois compradores/duas sessões a aceitar propostas ao mesmo tempo).
- [ ] Atualizar a página do motorista e a comparação/seleção do comprador.

### Fase C — transporte agrupado e paragens
- [ ] Definir relação operação–encomendas e paragens ordenadas.
- [ ] Preservar pagamentos, beneficiários, evidências e recibos por encomenda.
- [ ] Suportar entregas parciais sem concluir outras encomendas.
- [ ] Atualizar GPS, offline, eventos e administração.

### Fase D — QR, confirmação e recibos
- [ ] Implementar challenge temporário single-use por encomenda/paragem.
- [ ] Implementar código manual de contingência, expiração e bloqueio por tentativas.
- [ ] Criar ficha de recebimento auditável e PDF com referências e evidências.
- [ ] Testar duplicação, expiração, reutilização, destinatário incorreto e rede offline.

### Fase E — timeline e relatórios
- [ ] Corrigir captura de eventos simultâneos e impedir cascatas destrutivas no histórico.
- [ ] Expor timeline por participante através de RPC/query segura e paginação.
- [ ] Integrar históricos de comprador, fornecedor, motorista e administração.
- [ ] Criar métricas e relatórios com separação comercial, financeira e logística.

### Fase F — certificação E2E
- [ ] Dois ou mais compradores, fornecedores e motoristas.
- [ ] Pelo menos quatro propostas concorrentes para um pedido.
- [ ] Duas encomendas de compradores diferentes numa operação agrupada.
- [ ] Entrega parcial, entrega completa, cancelamento e reatribuição.
- [ ] Rede offline antes/durante/depois da recolha e entrega.
- [ ] Comprovativo sem crédito, crédito reconciliado, duplicação e tentativa de libertação antecipada.
- [ ] QR expirado, reutilizado, incorreto e código manual.
- [ ] RLS negativo por perfil, idempotência e auditoria.
- [ ] Preview web e testes com contas reais de QA antes de merge/deploy.

## 6. Critério de conclusão

O ciclo só pode ser declarado concluído quando os testes automatizados e E2E provarem, de forma independente, os estados comercial, financeiro e logístico. Um build verde ou replay de migrations não substitui testes com vários utilizadores e dados de ponta a ponta. Até lá, a AgriLink não deve ser descrita como E2E certificada.

## 7. Auditoria do catálogo remoto

A verificação read-only do schema real, constraints, índices, triggers, contagens de referência e ledger de migrations está documentada em [MARKETPLACE_LIFECYCLE_PRODUCTION_CATALOG_AUDIT_2026-12-13.md](./MARKETPLACE_LIFECYCLE_PRODUCTION_CATALOG_AUDIT_2026-12-13.md). Esta validação foi feita sem DDL/DML.

## 8. Próxima ação técnica

A próxima alteração deve ser uma migration/PR pequena e isolada para corrigir o ledger de eventos e acrescentar testes de regressão, mas apenas depois de verificar o catálogo remoto e confirmar que a cadeia de migrations pode ser reproduzida localmente sem tocar em produção. A seguir, desenhar e testar a tabela de propostas concorrentes em clone limpo, sem remover os campos antigos até existir migração de dados e compatibilidade validada.

## Referências do código auditado

- `supabase/migrations/20260917165958_reconstruct_freight_loads_baseline.sql`
- `supabase/migrations/20261007070000_freight_load_qr_access_and_pdf.sql`
- `supabase/migrations/20261008150000_criar_historico_transacional_e_comprovante_pedido.sql`
- `supabase/migrations/20261013113000_allow_pre_order_acceptance_without_gps_route.sql`
- `supabase/migrations/20261124180000_three_party_freight_negotiation.sql`
- `supabase/migrations/20261126233809_remove_daily_driver_limit_and_enforce_vehicle_maintenance.sql`
- `supabase/migrations/20261123120000_purchase_delivery_evidence.sql`
- `supabase/migrations/20261202161442_gate_preorder_completion_on_buyer_receipt.sql`
- `supabase/migrations/20261205230617_secure_marketplace_release_and_payout_bank_details.sql`
- `supabase/migrations/20261208233624_agrilink_enforce_institutional_custody_at_payment_intent.sql`
- `src/pages/MyPurchases.tsx`
- `src/pages/SupplierOrders.tsx`
- `src/pages/ProximasCargas.tsx`


## ADENDA — hardening do ledger de eventos (2026-12-13)

A leitura da cadeia de migrations confirmou que `20261009164221_qa_registar_eventos_transacionais_simultaneos.sql` já substitui os antigos ramos `ELSIF` por verificações independentes para estado e pagamento. A observação da auditoria estática inicial deve, por isso, ser interpretada como risco do código histórico, não como prova de que a última função reproduzida continuava a usar `ELSIF`.

Foi acrescentada a migration forward-only `20261213200000_harden_marketplace_event_ledger_retention.sql`, com as seguintes medidas:

- As três FKs do ledger para `pre_orders`, `orders` e `freight_loads` passam de `ON DELETE CASCADE` para `ON DELETE RESTRICT`, como defesa adicional aos triggers de bloqueio de remoção já existentes.
- O helper de escrita e as três funções de trigger passam a usar `SECURITY DEFINER` com `search_path = ''` e referências totalmente qualificadas.
- Estado comercial/logístico e estado financeiro continuam a gerar eventos independentes na mesma actualização.
- Alterações e remoções de atribuição de motorista passam a gerar `driver_assignment_changed`, incluindo os IDs anterior/actual na metadata.
- Alterações de veículo passam a gerar `freight_vehicle_assignment_changed`.
- O helper de escrita do ledger não fica executável por `anon`, `authenticated` ou `service_role`; é invocado apenas pelo contexto controlado das funções de trigger.

Foi acrescentado `supabase/tests/marketplace_transaction_event_ledger.test.sql` e o clean replay passou a executá-lo. O teste verifica as FKs RESTRICT, a existência dos triggers, a independência estrutural dos ramos de eventos, o `search_path` e os privilégios do helper.

**Limite importante:** este teste é estrutural/ACL. Não substitui um teste runtime com fixtures que altere simultaneamente estado e pagamento em cada entidade e conte os eventos produzidos. Esse cenário continua explicitamente pendente; não declarar o ledger funcionalmente certificado apenas com este teste.

A migration e o teste ainda aguardam CI e clean replay no novo HEAD. Não foram aplicadas ao Supabase remoto.


## ADENDA — decisão do fornecedor na negociação Web (2026-12-13)

Na revisão do perfil foi confirmado que a RPC `respond_to_freight_quote(uuid, boolean)` já autorizava o comprador e o fornecedor a responder, mas o cartão de propostas do fornecedor em `src/pages/Profile.tsx` não apresentava qualquer controlo para aprovar/recusar. O fluxo podia, assim, ficar à espera de uma decisão que o ecrã não permitia executar.

O commit `f7f499ea7b7c3dbfe89e0749feaeb3e6e6f93d20` — `fix(web): permite ao fornecedor aprovar propostas de frete` — corrige a interface:
- adiciona acções acessíveis de aprovar/recusar no perfil do fornecedor;
- apresenta separadamente a aprovação do comprador e do fornecedor;
- só apresenta o acordo como concluído quando a RPC confirma ambas as aprovações;
- esclarece que aprovação comercial não equivale a crédito bancário confirmado nem a prova de entrega.

A CI e o clean replay completos passaram no HEAD `f7f499e`. O clean replay executou a migration de hardening do ledger e o novo teste estrutural/ACL.

**Limite:** esta correcção fecha a ausência do controlo do fornecedor no fluxo actual, mas não cria propostas concorrentes. A proposta continua embutida em `freight_loads`, que recebe imediatamente o primeiro motorista; a Fase B continua por implementar. A validação browser autenticada/visual não foi executada porque não existe Preview Vercel válida para este HEAD.


## FASE B — propostas concorrentes de transporte (2026-12-13)

### Problema do modelo anterior

O fluxo anterior guardava a proposta directamente em `freight_loads` e preenchia `driver_id` no momento em que o primeiro motorista submetia o preço. Isto convertia uma proposta em atribuição logística, retirava a carga do mercado e impedia comparar ofertas. O trigger `keep_supplier_freight_approval_nonblocking` também tornava a aprovação do fornecedor não independente.

### Novo modelo implementado na branch

Migration: `20261213210000_competing_freight_proposals.sql`.

- `freight_load_proposals`: uma proposta independente por motorista/carga, com preço, método, veículo, rota, coordenadas resolvidas e ajustadas, revisão e estado.
- `freight_load_proposal_events`: trilho append-only para submissão, revisão, selecção, decisão do fornecedor, substituição e atribuição.
- Índice parcial impede mais de uma proposta activa do mesmo motorista para a mesma carga; outro índice impede mais de uma proposta seleccionada por carga.
- A submissão não actualiza `freight_loads`, não reserva a carga e não atribui motorista.
- O comprador recebe e compara propostas por preço/rota/motorista/veículo e escolhe uma.
- A selecção supersede a selecção anterior, se existir, e notifica fornecedor e motorista.
- O fornecedor só vê propostas seleccionadas e pode aprovar ou recusar.
- Só a aprovação do fornecedor atribui motorista/veículo e altera a carga para `accepted`. A trigger existente volta a validar carta aprovada/válida, veículo aprovado/activo, capacidade, segurança, manutenção, inspecção e seguro.
- Após atribuição, as propostas concorrentes restantes são fechadas como `superseded`.
- Uma recusa do fornecedor não atribui a carga e permite ao comprador seleccionar outra proposta.
- Revisões idempotentes actualizam a proposta pendente e incrementam `revision`; chamadas repetidas com os mesmos dados não criam notificações nem eventos duplicados.
- A rota resolvida e os pontos OSRM pertencem à proposta. Nenhum motorista altera as coordenadas partilhadas da carga ao cotar; as coordenadas em falta só são persistidas na carga quando a atribuição final é aprovada.
- As atribuições anteriores são preservadas por backfill: registos aprovados só são marcados `approved` quando os três estados antigos confirmavam aprovação; os restantes são identificados como `legacy_assigned`, sem fabricar uma aprovação.

### RPCs e segurança

- `submit_freight_quote(...)`: cria/revisa proposta; substitui e remove a assinatura legada que atribuía imediatamente.
- `select_freight_proposal(uuid)`: exclusivo do comprador, bloqueia a linha da carga e serializa selecções concorrentes.
- `respond_to_freight_proposal(uuid, boolean)`: exclusivo do fornecedor; só aceita a proposta seleccionada.
- `get_my_freight_proposals()`: leitura SECURITY INVOKER, sujeita a RLS; não depende de expor a nova tabela directamente na Data API.
- Escrita directa na tabela de propostas é revogada; o ledger de eventos não é exposto aos clientes.
- A trigger que forçava aprovação do fornecedor foi removida. A trigger de aprovação administrativa do motorista/veículo permanece como defesa na fronteira da atribuição.
- A tabela de propostas foi adicionada à publicação Realtime; os ecrãs do motorista, comprador e fornecedor actualizam as respectivas propostas.

### Web

- `ProximasCargas.tsx`: o motorista mantém a carga no mercado depois de propor, vê o estado da própria proposta, pode rever uma proposta pendente e recebe actualizações Realtime/polling.
- `Profile.tsx`: o comprador compara ofertas, vê o motorista/veículo e selecciona; o fornecedor vê a proposta escolhida e aprova/recusa.
- A interface separa claramente proposta submetida, selecção do comprador e atribuição final.
- As chamadas de leitura passam pelo RPC autenticado, mantendo RLS e evitando depender da exposição automática de novas tabelas públicas.

### Validação e limites

Foi adicionado `supabase/tests/competing_freight_proposals_contract.test.sql` ao clean replay. Verifica RLS, privilégios, índices de concorrência, ausência dos RPCs/triggers legados, segurança das RPCs, serialização e a condição de que a submissão não atribui a carga.

**Ainda não certificado:** o teste é estrutural/ACL, não é ainda um teste runtime completo com perfis autenticados concorrentes. Faltam testar duas ou mais submissões simultâneas, selecção concorrente, troca de selecção, recusa do fornecedor, aprovação final com trigger documental e regressão do checkout/commissionamento. Browser E2E e Preview continuam pendentes. Não aplicar esta migration ao Supabase remoto antes de clean replay, fixtures runtime, backup/restauro e revisão do catálogo remoto.


### Preservação do fluxo de transporte genérico

A nova gate comercial é aplicada apenas quando `freight_loads.pre_order_id` está associado a uma pré-compra marketplace. Cargas genéricas sem pré-compra continuam a usar `accept_freight_load(uuid, uuid, boolean)`, mantendo as validações de motorista, carta, veículo, capacidade, segurança, manutenção, inspecção e seguro. A ligação a uma pré-compra não pode ser alterada depois de estabelecida nem depois de existir atribuição.

A coluna `supplier_quote_approved` passa a ter default `false`; cargas marketplace sem motorista são normalizadas para `false`. A trigger de atribuição exige preço acordado, aprovação do comprador e aprovação do fornecedor para cargas marketplace, mas não impõe essas aprovações comerciais às cargas genéricas.

O ledger `freight_load_proposal_events` é append-only: UPDATE/DELETE são bloqueados por trigger e a eliminação do actor é restringida para preservar a autoria.


### Reabertura segura após desatribuição

A atribuição marketplace exige agora, além das flags comerciais, uma proposta persistida com o mesmo motorista e veículo, estado `approved`, selecção do comprador registada e resposta do fornecedor registada. A RPC genérica de aceitação não consegue reutilizar flags antigas para contornar esta condição.

Quando uma carga marketplace não paga é reaberta para `available`, `open` ou `agendado` e perde o motorista, a trigger encerra a proposta anteriormente aprovada como `superseded`, grava o evento e limpa preço, veículo, distância/duração e aprovações antigas. Não permite esta reabertura depois de o pagamento começar nem depois de a carga entrar noutro estado operacional. A nova atribuição exige uma nova proposta, nova selecção e nova aprovação do fornecedor.
