# ADENDA — atualização do estado do PR #130 (2026-12-13, verificação posterior)

> Esta adenda prevalece sobre os estados de execução anteriores quando se referem ao HEAD actual; os registos históricos abaixo foram preservados.

- HEAD confirmado: `dc8f0edf0faf6c54c4fb01ecbd1ea6d8b1f4ebaa`.
- PR #130: aberto, Draft, não merged.
- GitHub Actions: CI `push` e `pull_request` concluídos com sucesso.
- Supabase clean migration replay: `push` e `pull_request` concluídos com sucesso.
- Driver freight notification SQL: concluído com sucesso em `pull_request`.
- Check combinado: falha apenas em `Vercel`, com `Deployment rate limited — retry in 24 hours` / `api-deployments-free-per-day`.
- Não há Preview Vercel confirmada para este SHA. Uma Preview Ready de commit anterior não valida o HEAD actual.
- Não será contratado plano pago nem repetidas tentativas de deployment. A validação browser E2E permanece bloqueada até existir Preview gratuita utilizável ou ambiente de teste equivalente.
- Nenhuma migration, DDL, DML ou alteração financeira foi aplicada ao Supabase remoto nesta continuação.

---

# ADENDA — estado de validação após revisão contínua (2026-12-13 08:25 UTC)

> Este adendo actualiza o estado de execução; não substitui nem apaga as evidências históricas abaixo.

- PR: #130 — permanece Draft, aberto e não merged.
- HEAD desta adenda: `25f07b4f1980dbcacfa7c47642f4f22150952d08`.
- Commit anterior `b7ed063ae9c5c34f7169f04b15acfeb0e09f7ac4`: CI, clean replay (push e pull_request) e Driver freight notification SQL terminaram com sucesso.
- Commit actual: o job `Marketplace SQL integration tests (isolated PostgreSQL fixtures)` terminou com sucesso no run `49086850775`; build, clean migration replay, driver notification verification e análise TypeScript ainda estavam em execução na última consulta. CodeQL terminou com conclusão `neutral`, não success. Supabase Preview foi skipped.
- Alteração GPS em `src/pages/ProximasCargas.tsx`: a leitura agora ordena `recorded_at DESC` e escolhe a primeira amostra por carga. A CI do commit anterior passou; não existe ainda teste de componente/browser que prove o comportamento em runtime.
- Alteração administrativa em `src/components/admin/AdminFreightOperations.tsx`: erros nas consultas de pré-compras e liquidações deixam de ser apresentados como ausência de registos. A UI mostra estado explícito de consulta indisponível. A alteração está pendente de build/type-check e de teste de componente com erros simulados.
- Bloqueio GPS ainda aberto: `pendingLocationRef` continua em memória e retém no máximo uma amostra por carga. Não suporta recuperação após refresh/fecho/crash. A implementação de IndexedDB não deve avançar até confirmar o contrato RPC de batch, idempotência e semântica de ACK; retry após timeout pode duplicar histórico se o servidor não tiver chave de idempotência.
- Bloqueio Web ainda aberto: a Preview Vercel continua indisponível/skip; não há browser E2E nem teste visual autenticado neste HEAD.
- Supabase remoto: sem migrations, DDL, DML ou alterações financeiras executadas por esta sequência. A revisão remota descrita abaixo continua a ser evidência read-only anterior, não uma verificação pós-aplicação.
- Decisão: manter PR #130 Draft; não fazer merge, deploy, aplicação de migrations nem certificação E2E.

---

# Revisão funcional Web e plano controlado de aplicação Supabase — 2026-12-13

## 1. Estado e evidência de referência

- Repositório: `TheRuralTeam/agrilinks`.
- Branch: `audit/marketplace-lifecycle-20261213`.
- PR: #130, Draft, aberto e não merged.
- HEAD auditado: `cdf43cd77e46acf939ef76aec9504e27306ff92b`.
- CI push: run `49084997890` — success.
- CI pull_request: run `49085003563` — success.
- Driver freight notification SQL: run `49085003566` — success.
- Supabase clean replay push: run `49084997894` — success.
- Supabase clean replay pull_request: run `49085003525` — success.
- O clean replay reconstruiu a base local desde zero, executou os testes SQL configurados e verificou o ledger final. Os dois workflows terminaram com sucesso no mesmo HEAD.
- Projeto remoto AgriLink: `oqcrfqtlfqwrxxmsjpaf`, estado `ACTIVE_HEALTHY`, PostgreSQL 17.6.1, região `sa-east-1`. Última versão no ledger remoto observada: `20261212214852`; 254 registos no ledger consultado.
- Nenhuma migration foi aplicada ao Supabase remoto; nenhum dado financeiro/logístico foi alterado.

### Limite de QA visual

Não foi possível obter uma Preview Vercel para este commit: a integração não encontrou um projeto Vercel ligado ao repositório/commit. O check Vercel continua bloqueado por quota `api-deployments-free-per-day`. A tentativa de leitura do domínio público também não foi acessível pela ferramenta. Assim, a revisão abaixo é uma revisão estática/funcional do código e dos testes automatizados; não é uma certificação visual ou browser E2E.

## 2. Revisão funcional Web

### Fluxos e controlos positivos observados

- `src/App.tsx` separa rotas públicas, autenticadas, por papel e administrativas. As páginas financeiras e de contas bancárias exigem `manage_payments`; operações de carga exigem papel motorista; o painel administrativo exige permissões.
- `src/pages/SupplierOrders.tsx` carrega pré-compras dos produtos pertencentes ao fornecedor, filtra registos removidos e responde através de `respond_to_pre_order`, sem escrita directa de estado no cliente.
- `src/pages/MyPurchases.tsx` filtra compras por `user_id`, carrega evidências de entrega e URLs assinados, e distingue o estado comercial do estado financeiro. O checkout consulta resumo e beneficiários autorizados.
- `src/features/orders/adminPreOrderService.ts` usa a RPC `respond_to_pre_order` e exige uma linha devolvida pelo servidor antes de tratar a operação como confirmada.
- `src/features/freight/freightDeliveryService.ts` valida campos e coordenadas antes de chamar as RPCs de handover/evidência.
- `src/pages/AdminPaymentOperations.tsx` explica que comprovativo do comprador não é prova de crédito bancário, pede referência independente e só chama a RPC de libertação depois de entrega, reconciliação e snapshot serem validados pelo servidor.
- `src/pages/MapView.tsx` escolhe explicitamente a posição GPS mais recente comparando `recorded_at`; esse padrão deve ser reutilizado nas outras vistas.

### Achados a corrigir antes da certificação Web

| Prioridade | Ficheiro / área | Achado e impacto | Critério de correcção |
|---|---|---|---|
| P1 | `src/pages/ProximasCargas.tsx` — `pendingLocationRef` | A fila offline Web vive apenas num `useRef` em memória e guarda no máximo a última amostra por carga. Refresh, fecho do separador ou crash antes da reconexão perde a amostra ainda não confirmada pelo servidor. | Outbox persistente (IndexedDB), chave por carga/amostra, retry com backoff, remoção apenas após ACK do servidor, limite/retention explícitos e teste offline → reload → reconnect. Não eliminar silenciosamente amostras pendentes. |
| P1 | `src/pages/ProximasCargas.tsx` — `loadLocations` | A consulta a `freight_load_locations` não ordena por `recorded_at`; `Object.fromEntries` pode deixar uma posição arbitrária quando há várias amostras para a mesma carga. | Ordenar descendentemente por `recorded_at` e escolher a primeira amostra por carga; testar amostras fora de ordem e timestamps iguais. |
| P1 | `src/components/admin/AdminFreightOperations.tsx` | Falhas em `orderResult` e `settlementResult` são apenas escritas em `console.warn`; a UI continua com arrays vazios e pode mostrar “Sem pré-compra” ou omitir a liquidação, confundindo falha de consulta com ausência de registo. | Estados de erro por secção; não apresentar “sem dados” quando a consulta falhou; permitir retry e deixar o bloqueio visível ao operador. |
| P2 | `src/pages/SupplierOrders.tsx` | A consulta de produtos selecciona apenas `id,product_type`, e a quantidade é apresentada sempre em kg. O marketplace usa `sale_unit`; produtos vendidos noutra unidade ficam com informação incorrecta. | Incluir `sale_unit` na consulta/tipo e apresentar a unidade real, com fallback explícito apenas quando ausente. |
| P2 | `src/components/admin/AdminFreightOperations.tsx` | A lista administrativa limita cargas a 250 sem paginação. Registos antigos podem desaparecer da pesquisa/histórico operacional. | Paginação por cursor/offset com ordenação estável, total/estado de carregamento e teste com mais de 250 cargas. |

### Matriz de QA funcional ainda pendente

Não foram executados com browser e perfis autenticados distintos, porque não existe Preview utilizável associada ao HEAD. Os seguintes cenários continuam BLOCKED/NOT RUN:

1. Comprador cria pré-compra; fornecedor recebe notificação, consulta e aceita/recusa.
2. Motorista aprovado recebe carga disponível; motorista com carta pendente, veículo pendente, seguro/inspecção/manutenção expirados ou capacidade insuficiente é recusado.
3. Motorista envia proposta; comprador aprova ou rejeita; preço e snapshot permanecem consistentes.
4. Checkout só abre quando produto, transporte e beneficiário autorizado estão elegíveis.
5. Comprovativo do comprador não marca crédito como recebido; reconciliação usa referência bancária independente.
6. Fornecedor confirma handover; motorista confirma recolha; GPS acompanha a carga em trânsito.
7. Web mantém amostras offline após refresh e sincroniza sem duplicados quando a ligação regressa.
8. Motorista submete foto/assinatura/posição; comprador confirma recebimento; conclusão comercial não antecipa a confirmação logística/financeira.
9. Administrador vê eventos, evidências e estados sem confundir erro de consulta com ausência de dados.
10. Repetição de pedidos/RPC, refresh, concorrência, cancelamento e utilizador sem relação são testados sem duplicar pagamento/alocação nem expor dados.

A certificação E2E exige contas de comprador, fornecedor, motorista e administrador, com permissões distintas e dados sintéticos controlados.

### Limite dos testes SQL de retenção

`marketplace_history_delete_guards.test.sql` e `user_history_delete_guards.test.sql` verificam estruturalmente a existência de triggers, definições de funções, ordem dos guards, RLS e privilégios. **Não simulam ainda tentativas de DELETE com registos sintéticos que representem cada tipo de histórico.** Antes da aplicação remota, acrescentar/executar testes negativos de runtime que tentem eliminar produto, pré-compra, encomenda, carga e utilizador com histórico e confirmem que a operação falha sem alterar linhas ou totais. O teste de notificações de motorista, em contraste, já exercita transições e tentativas de INSERT/UPDATE em fixtures isoladas.

## 3. Estado remoto e blockers P0

Consulta read-only recente ao catálogo confirmou:

- A assinatura legada `public.submit_freight_quote(uuid,text,numeric,numeric,integer)` continua instalada e EXECUTE continua concedido a `authenticated`.
- A assinatura actual de 11 parâmetros também existe.
- `private.enforce_approved_driver_freight_assignment()` não existe.
- O trigger `trg_enforce_approved_driver_freight_assignment` não existe.
- `notify_verified_drivers_of_preorder_load()` remoto continua com o comportamento legado sem aprovação estrita de carta/veículo.
- As tabelas remotas `payment_refunds`, `freight_tracking_locations` e `freight_settlements` existem e estavam vazias no snapshot consultado. Os seus contratos de colunas, constraints, índices e policies foram comparados com as migrations de restauração versionadas; não foram encontrados registos nessas três tabelas no snapshot.

**Conclusão:** a reconstrução local está verde, mas a protecção de despacho continua ausente em produção. Transporte permanece bloqueado para certificação E2E.

### Supabase Advisors — baseline

A consulta de issues devolveu zero findings de severidade critical. Permanecem warnings que exigem triagem, não correcção indiscriminada:

- 3 funções `SECURITY DEFINER` executáveis por anon: `validate_agent_code`, `submit_public_contact` e `get_current_legal_documents`; são superfícies públicas intencionais, mas devem manter rate-limit, validação e retorno mínimo.
- 131 funções `SECURITY DEFINER` executáveis por authenticated; rever autorização interna/grants por função, sem revogar em lote.
- 137 findings de inicialização de funções Auth em policies RLS.
- 173 grupos de policies permissivas múltiplas.
- Protecção contra palavras-passe comprometidas desactivada.
- Extensão `pg_net` instalada em `public`.

Estes avisos devem ser triados por função/policy e comparados com o baseline antes e depois de qualquer DDL. Não usar os números agregados como justificação para alterações em massa.

## 4. Plano controlado de aplicação ao Supabase

### Gate 0 — proibições enquanto a preparação não estiver aprovada

- Não executar `supabase db push` global.
- Não executar `migration repair` nem marcar versões como aplicadas sem prova semântica.
- Não aplicar migrations, DDL/DML, seed, pagamentos ou dados sintéticos na produção.
- Não fazer merge nem deploy.
- Não contornar o limite de deployments da Vercel.

### Gate 1 — backup verificável antes de qualquer escrita

O plano Free não oferece PITR/backup gerido equivalente ao necessário para esta alteração. Antes de qualquer DDL:

1. Produzir dump completo PostgreSQL 17 compatível, incluindo schemas, funções, triggers, policies, grants e dados necessários à recuperação.
2. Exportar separadamente os objectos de Storage/buckets e guardar inventário de Edge Functions/configuração; um dump SQL não contém os bytes dos ficheiros de Storage.
3. Guardar o dump cifrado, com acesso mínimo, sem partilhar credenciais ou dados pessoais no chat/logs.
4. Guardar cópia do ledger `supabase_migrations.schema_migrations`, contagens de tabelas e definições de funções críticas.
5. Validar o ficheiro (`pg_restore --list`) e efectuar restore de ensaio num PostgreSQL isolado. Se não existir backup íntegro e restore testado, parar.

### Gate 2 — reconciliação do ledger

Inventário observado anteriormente: 270 ficheiros locais, 254 versões remotas, 91 timestamps exactos, 51 candidatos nominais únicos, 128 ficheiros sem par nominal, 112 versões remotas sem par nominal e 63 versões remotas sem nome descritivo. Estes números não são uma lista de migrations pendentes.

Em particular, as migrations locais `20261206120000` e `20261208130000` estão ausentes do ledger, embora o remoto já contenha versões posteriores até `20261212214852`. A migration forward-only `20261213140000_enforce_approved_driver_dispatch_forward.sql` consolida a remoção da RPC legada, notificação elegível e guard de atribuição.

Antes de aplicar:
- comparar SQL das duas migrations antigas com a migration consolidada;
- confirmar que não há efeitos adicionais que se percam;
- definir por escrito como as versões antigas serão reconciliadas no ledger depois da aplicação e verificação da migration consolidada;
- não aplicar versões antigas fora de ordem nem executar `db push` para “resolver” o drift.

### Gate 3 — replay contra cópia isolada do estado remoto

O clean replay desde zero já passou no HEAD de referência, mas não reproduz o drift entre ledger e catálogo remoto. Antes de produção, restaurar um dump sanitizado/isolado do estado remoto e aplicar apenas a sequência proposta. Verificar funções, overloads, triggers, grants, RLS, policies, constraints, índices, contagens e dependências.

### Gate 4 — sequência candidata forward-only

Depois dos Gates 1–3 e da revisão do ledger, a sequência candidata é:

1. `20261213100000_enforce_latest_kyc_status_for_beneficiary_activation.sql`
2. `20261213120000_revoke_beneficiary_access_on_kyc_regression.sql`
3. `20261213130000_enforce_custody_review_actor_separation.sql`
4. `20261213140000_enforce_approved_driver_dispatch_forward.sql`
5. `20261213150000_restore_p2p_beneficiary_controls_forward.sql`
6. `20261213160000_preserve_marketplace_history_on_delete.sql`
7. `20261213165000_restore_payment_refunds_contract_forward.sql`
8. `20261213167500_restore_legacy_freight_tracking_locations_forward.sql`
9. `20261213168000_restore_freight_settlements_contract_forward.sql`
10. `20261213170000_preserve_user_financial_history_on_delete.sql`

Esta lista é uma proposta sujeita aos Gates 1–3, não uma ordem de execução autorizada. Cada migration deve ser aplicada e verificada isoladamente; parar imediatamente se a definição remota divergir do pressuposto ou se houver lock/erro inesperado.

### Gate 5 — verificações pós-aplicação

Após autorização explícita e aplicação controlada:

- confirmar que a assinatura de 5 parâmetros de `submit_freight_quote` não existe;
- confirmar que a assinatura actual mantém apenas os papéis EXECUTE esperados;
- confirmar existência e definição do guard privado e do trigger de atribuição;
- confirmar que notificações retroactivas apenas atingem motoristas elegíveis e não duplicam;
- confirmar tabelas P2P de controlo, RLS, append-only e RPCs administrativas;
- confirmar separação entre criador/revisor de custódia;
- confirmar guards de histórico de produtos, pré-compras, encomendas, cargas e utilizadores;
- comparar contagens e totais financeiros antes/depois; nenhuma migration deste plano deve criar pagamentos, alocações ou liquidações;
- repetir Supabase Advisors e comparar com o baseline; justificar cada finding novo.

### Gate 6 — rollback e recuperação

As migrations são forward-only e não têm rollback destrutivo automático. Se uma verificação falhar:
- interromper a sequência;
- não remover triggers/guards nem reactivar a RPC antiga como workaround;
- avaliar uma migration correctiva forward-only;
- se a integridade da base estiver comprometida, restaurar o backup verificado, com janela de indisponibilidade e plano de reconciliação de dados posteriores ao backup;
- repor separadamente os objectos de Storage e validar Auth/Edge Functions.

O rollback por restore só é aceitável com backup e ensaio de recuperação comprovados. Sem isso, não há autorização técnica para DDL em produção.

## 5. Decisão de release

**Estado: NÃO APROVADO PARA APLICAÇÃO REMOTA OU CERTIFICAÇÃO E2E.**

Aprova-se apenas:
- clean replay isolado no HEAD indicado;
- CI, build, TypeScript, lint e testes automatizados verdes;
- continuação da revisão estática Web;
- preparação do plano de reconciliação/backup.

Permanecem bloqueados:
- QA browser E2E por falta de Preview;
- correções P1 da outbox GPS e leitura da posição mais recente;
- revisão completa dos 128 ficheiros locais e 112 versões remotas sem par nominal;
- backup e restore de ensaio;
- aplicação remota e certificação financeira/logística.

Qualquer alteração ao Supabase remoto exige autorização explícita depois de os gates de backup, ledger e replay contra cópia remota estarem aprovados.

---

# ADENDA — contrato de histórico GPS e idempotência (2026-12-13)

## Descoberta na revisão do rastreamento Web

A revisão de `src/pages/ProximasCargas.tsx` e da RPC `record_freight_load_location` confirmou dois riscos:

- A fila de posições pendentes estava apenas em memória (`pendingLocationRef`) e guardava uma amostra por carga; refresh, fecho do separador ou crash podiam perder dados ainda não confirmados.
- A RPC antiga insere uma linha no histórico sempre que recebe `p_record_history = true`. Se o servidor gravar a amostra e a resposta se perder, o retry pode duplicar o histórico.

A leitura read-only do catálogo remoto confirmou que `freight_load_location_history` existe e tem RLS activo, mas não estava criada por uma migration versionada encontrada no repositório. O catálogo remoto também não tinha `client_sample_id` no histórico nem `sampled_at` na posição actual. A policy remota existente `Freight parties can view location history` é limitada aos intervenientes da carga; não foi encontrada policy pública de leitura.

## Correção preparada no PR

Foi adicionada a migration forward-only:

- `supabase/migrations/20261213180000_restore_idempotent_freight_location_history.sql`

A migration:

- repõe o contrato da tabela de histórico no clean replay, sem apagar ou reescrever histórico existente;
- adiciona uma chave de amostra do cliente com índice único parcial;
- preserva o instante de captura separadamente do timestamp de gravação do servidor;
- cria a RPC `record_freight_load_location_sample`, que valida motorista atribuído, estado `in_transit`, coordenadas e telemetria;
- trata retries com a mesma chave e o mesmo payload como idempotentes, rejeitando reutilização da chave com dados diferentes;
- impede que uma amostra antiga, sincronizada com atraso, substitua uma posição mais recente;
- mantém leitura de histórico limitada a participantes e retira escrita directa de clientes na tabela de histórico.

Foi adicionado `supabase/tests/freight_location_history_contract.test.sql` e o clean replay passou a executá-lo. Os tipos Supabase incluem agora os novos campos e a nova RPC.

## Evidência automatizada observada

No HEAD `753269dd0744bdc1f542d6191831878f840f1a2c`:

- CI `push` — success (run `49090325213`);
- CI `pull_request` — success (run `49090331951`);
- Driver freight notification SQL `pull_request` — success (run `49090331954`);
- Supabase clean migration replay `pull_request` — success (run `49090331875`), incluindo o novo teste GPS;
- Supabase clean migration replay `push` — ainda em execução na última consulta.

## Limites que permanecem

- A página Web ainda chama a RPC antiga `record_freight_load_location`; a nova RPC idempotente ainda não foi ligada ao cliente.
- A fila offline continua em memória. A persistência IndexedDB e a sincronização ordenada após refresh ainda não foram implementadas.
- O teste GPS actual valida o contrato estrutural, RLS, privilégios, índice de idempotência e definição da RPC; ainda não executa cenários runtime de duas chamadas idênticas, timeout/retry ou concorrência com fixtures autenticadas.
- Não houve browser E2E nem teste visual autenticado, porque a Preview Vercel continua bloqueada pela quota gratuita `api-deployments-free-per-day`.
- Nenhuma migration, DDL, DML ou alteração de dados foi aplicada ao Supabase remoto.

**Decisão:** contrato GPS aprovado apenas em clean replay isolado. Não declarar rastreamento offline concluído nem aplicar a migration à produção. Próximo passo técnico: ligar o cliente à nova RPC e implementar a outbox IndexedDB com ACK confirmado, ordem por timestamp e testes de retry/reload.


## ADENDA — outbox GPS persistente na Web (2026-12-13)

### Implementação preparada no PR #130

Foram adicionados:

- `src/lib/freightLocationOutbox.ts`: armazenamento IndexedDB com chave estável por amostra, consulta por carga e ordenação pelo instante de captura;
- `src/lib/freightLocationOutbox.test.ts`: testes da criação do identificador, ordenação, isolamento por carga, confirmação do servidor e retenção em caso de falha;
- integração em `src/pages/ProximasCargas.tsx`: a posição é persistida localmente antes de qualquer pedido de rede; a sincronização chama `record_freight_load_location_sample`, envia o mesmo `sample_id` e payload nos retries e remove cada amostra apenas depois de a RPC responder sem erro.

A sincronização é serializada por carga dentro da página e aplica espera progressiva aos retries transitórios, limitada a cinco minutos. Uma falha de rede mantém a amostra e as seguintes na fila; falhas de autorização/validação interrompem a partilha e não apagam a evidência local. Falha de armazenamento impede o envio da amostra e apresenta erro ao motorista, sem descarte silencioso.

### Limites de validação

- Os testes unitários exercitam o contrato de fila através de um store em memória; ainda não simulam o motor IndexedDB real do browser.
- Não foi executado browser E2E para refresh, fecho/reabertura de separador, modo offline, reconexão, quota IndexedDB ou múltiplos separadores.
- A nova RPC continua dependente da migration `20261213180000_restore_idempotent_freight_location_history.sql`, que não foi aplicada ao Supabase remoto.
- Ainda faltam testes SQL de runtime com fixtures autenticadas para retry idempotente, reutilização divergente do ID, ordenação temporal e motorista não atribuído.
- Não foi validado o comportamento em dispositivos móveis ou browsers com armazenamento privado/restrito.

**Estado:** implementação Web preparada no PR; testes automatizados pendentes de execução no HEAD actual; validação IndexedDB/browser e integração remota não realizadas. Não certificar rastreamento offline nem aplicar a migration à produção.


## ADENDA — gate de qualidade pré-deployment Web e correcção TypeScript (2026-12-13)

Foi criado `docs/qa/PRE_DEPLOYMENT_QUALITY_GATE_WEB_2026-12-13.md`, que formaliza os gates de integridade/dependências, frontend/TypeScript, backend/Edge Functions, Supabase/RLS/migrations, segurança/privacidade, UI/UX/acessibilidade/responsividade, E2E/resiliência e fluxos críticos do marketplace.

### Falha encontrada e correcção

No CI do HEAD `f5015b0f8e8002e87cdfa465a3535fa62c3b8150`, o lint passou, mas `type-check:strict` falhou em dois pontos de `src/lib/freightLocationOutbox.test.ts`:

- argumento `stable-id` não era compatível com o tipo template inferido a partir de `crypto.randomUUID()`;
- o helper de teste passava identificadores arbitrários, embora a função só devesse exigir um identificador estável string (a validação de UUID pertence ao contrato servidor/RPC).

A assinatura de `createQueuedFreightLocation` foi corrigida para declarar explicitamente `sampleId: string = crypto.randomUUID()`. Isto mantém UUID como valor gerado por omissão e permite injectar IDs determinísticos nos testes. Não se desactivou nem relaxou o TypeScript strict.

Correcção: commit `5a8ba23ea8b1081f070b071dac2ea5f0872cc39d` — `fix(gps): aceita identificadores estáveis nos testes da fila`.

### Estado de validação

A execução inicial no HEAD anterior confirmou:
- lint: success;
- TypeScript strict: failure, com os dois erros acima;
- testes e build: skipped por dependência da etapa TypeScript;
- marketplace SQL integration: success;
- Supabase clean migration replay: success;
- driver freight notification SQL: success.

A validação foi reiniciada depois da correcção e da documentação. Os resultados do novo HEAD têm de ser consultados antes de qualquer decisão; não presumir que a correcção resolveu todos os bloqueios.

### Limitações ainda abertas

- A outbox GPS usa IndexedDB no browser, mas os testes unitários actuais usam um store em memória; falta teste de integração com IndexedDB real.
- Falta provar recuperação de amostras pendentes após refresh/fecho e reabertura do separador, reconexão, quota excedida e múltiplos separadores.
- A página ainda exige que o motorista inicie explicitamente a partilha GPS após regressar à página; a recuperação visível/sincronização de amostras pendentes após reload deve ser validada e melhorada sem reactivar tracking sem consentimento.
- Browser E2E e revisão visual no commit exacto permanecem bloqueados até existir Preview Vercel válida.
- Não houve deployment, merge nem alteração remota do Supabase.

**Decisão:** manter PR #130 em Draft. Não iniciar deployments até a CI integral ficar verde no HEAD exacto, a revisão de segurança/UX terminar e os testes browser essenciais estarem executados.


### Recuperação explícita da outbox após reabertura

Na revisão adicional de `ProximasCargas.tsx), foi identificado que as amostras antigas permaneciam guardadas no IndexedDB após refresh, mas só eram sincronizadas quando chegava uma nova amostra GPS ou um evento `online`. Ao retomar explicitamente a partilha GPS, a página agora chama primeiro a rotina de flush da outbox antes de depender de uma nova leitura GPS.

Correcção: commit `30e95d87b43e3c22e6f8f6125be53f34e1bc2998` — `fix(gps): sincroniza amostras pendentes ao retomar a partilha`.

A retoma continua a exigir acção explícita do motorista; não reactivamos tracking nem recolha de localização silenciosamente após reload. Falta ainda apresentar contagem/estado visível de amostras pendentes e validar o fluxo em browser com IndexedDB real.


## ADENDA — reconciliação da revisão Web e retry GPS (2026-12-13)

Esta adenda prevalece sobre notas históricas anteriores quando descrevem funcionalidades entretanto implementadas na mesma branch.

### Estado do código confirmado

- A fila GPS IndexedDB está integrada em `src/pages/ProximasCargas.tsx`: a amostra é persistida antes da chamada RPC, usa `sample_id` estável e só é removida depois de ACK sem erro.
- A recuperação da fila ao retomar explicitamente a partilha GPS já existe; o tracking não é reactivado automaticamente após reload.
- Foi identificado e corrigido um defeito no backoff: antes, uma falha definia `locationRetryAtRef`, mas não agendava uma nova tentativa. Se o evento `online` ocorresse antes do fim do backoff e não surgisse outra posição, a fila podia ficar pendente.
- O commit `3361260a55f63164c0bb394dd0b8ae4730ba7145` agenda um retry com `setTimeout` ao fim do intervalo progressivo e limpa o temporizador quando a partilha termina. Também limpa o watcher GPS e o listener `online` no unmount da página.
- `src/pages/SupplierOrders.tsx` já lê e apresenta `product_unit_snapshot`; a quantidade não é rotulada arbitrariamente em kg. Registos históricos sem snapshot mostram explicitamente “Unidade não registada”.
- `src/components/admin/AdminFreightOperations.tsx` já tem paginação de 50 cargas, contagem total e estados separados para falhas na consulta de pré-compras/liquidações. Não confunde essas falhas com ausência de dados.

### Validação ainda necessária

- Os testes da outbox continuam a usar store em memória; falta teste de integração com IndexedDB real (por exemplo, ambiente jsdom com IndexedDB compatível) e cenário browser offline → reload → reconnect.
- Falta validar retry automático com fake timers e integração do temporizador no componente, incluindo interrupção/unmount e falha de autorização.
- O novo commit ainda aguarda CI completa; não apresentar os resultados do HEAD anterior como evidência do novo SHA.
- Não existe Preview Vercel confirmada para o HEAD; browser E2E autenticado e revisão visual continuam NOT RUN/BLOCKED.
- A migration GPS e as restantes migrations da branch não foram aplicadas ao Supabase remoto.

### Decisão

Manter PR #130 em Draft. A correcção do retry é implementação de código, não prova E2E. Prosseguir com testes automatizados e revisão Web; manter bloqueados merge, deployment, migrations remotas e certificação até aos respectivos gates estarem satisfeitos.


## ADENDA — decisão do fornecedor e validação do ledger (2026-12-13)

### Correcção Web

A página `src/pages/Profile.tsx` apresentava propostas de frete ao fornecedor sem acções de resposta, apesar de a RPC já aceitar a decisão do fornecedor. O commit `f7f499ea7b7c3dbfe89e0749feaeb3e6e6f93d20` adiciona aprovar/recusar, estados independentes de comprador/fornecedor e texto que separa aprovação comercial de confirmação financeira e entrega.

### Validação do commit f7f499e

- CI (push): success.
- CI (pull_request): success.
- Driver freight notification SQL: success.
- Clean replay (pull_request): success, incluindo todas as migrations, testes de beneficiários, histórico, unidade comercial, GPS runtime e ledger.
- A stack isolada foi encerrada com sucesso.
- Clean replay (push): execução separada ainda não confirmada nesta adenda.
- Preview Vercel e browser E2E autenticado: bloqueados/NOT RUN; o check Vercel não prova Preview publicada quando o deployment é ignorado.

### Limitações remanescentes

- A proposta continua embutida em `freight_loads`; o primeiro motorista continua a ocupar a carga. Propostas concorrentes independentes ainda não estão implementadas.
- Transporte agrupado, várias encomendas/paragens e evidência/recibo por encomenda continuam por implementar.
- O teste do ledger é estrutural/ACL; falta um teste runtime com fixtures que altere simultaneamente estado e pagamento e verifique todos os eventos produzidos.
- A UI corrigida ainda precisa de browser E2E e revisão visual no commit exacto.

**Decisão:** manter PR #130 em Draft. Não fazer merge, deployment, nem aplicar migrations ao Supabase remoto nesta fase.


## FASE B — propostas concorrentes de transporte (2026-12-13)

### Implementação na branch

- [x] Migration forward-only para propostas independentes por motorista/carga.
- [x] Submissão/revisão sem atribuição imediata nem mutação da rota partilhada.
- [x] Selecção exclusiva do comprador, com lock da carga e apenas uma proposta seleccionada.
- [x] Aprovação/recusa independente do fornecedor.
- [x] Atribuição final apenas depois da aprovação do fornecedor, com validação documental pela trigger existente.
- [x] Encerramento das propostas concorrentes quando a atribuição fica concluída.
- [x] Backfill conservador das atribuições legadas sem fabricar aprovação.
- [x] RLS, RPC de leitura sujeito a RLS, privilégios mínimos e ledger privado.
- [x] UI do motorista, comprador e fornecedor ligada aos novos RPCs e Realtime/polling.
- [x] Teste de contrato/ACL integrado no clean replay.

### Gates ainda por executar

- [ ] Clean replay no HEAD exacto desta fase, incluindo a nova migration e teste.
- [ ] Teste runtime com fixtures: pelo menos dois motoristas submetem propostas para a mesma carga; a carga permanece sem motorista.
- [ ] Testar revisão idempotente do mesmo motorista e impedir propostas duplicadas.
- [ ] Testar selecção concorrente do comprador e substituição da proposta seleccionada.
- [ ] Testar recusa do fornecedor e selecção de uma proposta alternativa.
- [ ] Testar aprovação do fornecedor com carta/veículo válidos e atribuição final única.
- [ ] Testar rejeição da atribuição se carta, veículo, capacidade, manutenção, inspecção ou seguro deixarem de estar válidos após a proposta.
- [ ] Testar que propostas concorrentes são fechadas depois da atribuição.
- [ ] Regressão checkout, comissão, pagamento, entrega e reconciliação.
- [ ] Browser E2E autenticado por comprador, fornecedor e motorista no Preview do commit exacto.
- [ ] Revisão visual responsiva e acessibilidade dos três perfis.

**Estado:** Implementação na branch — Em validação. Não certificada. Sem aplicação remota, merge ou deployment.


### Cobertura adicional da Fase B

Foi criado `supabase/tests/competing_freight_proposals_runtime.test.sql`, com fixtures sintéticas e rollback integral. O cenário cobre:
- submissão de dois motoristas para a mesma carga sem atribuição imediata;
- retry idempotente e revisão de preço pelo mesmo motorista;
- selecção do comprador e substituição da proposta seleccionada;
- recusa do fornecedor sem atribuição;
- nova proposta após supersessão e aprovação final do fornecedor;
- atribuição única, fecho das propostas concorrentes e eventos de auditoria;
- visibilidade RLS por comprador, fornecedor e cada motorista;
- preservação do fluxo de aceitação de carga genérica sem pré-compra.

Este teste foi integrado no clean replay. Ainda aguarda execução verde no HEAD final. A concorrência real entre sessões simultâneas e browser E2E continuam pendentes.


A cobertura runtime foi ampliada para validar também a reabertura de uma carga marketplace não paga: desatribuição do motorista, supersessão da aprovação anterior, limpeza de flags/preço/veículo, rejeição de uma tentativa de aceitação pela RPC genérica e nova atribuição apenas após nova proposta, selecção e aprovação. O mesmo teste verifica que o fluxo genérico sem pré-compra continua funcional. A execução no clean replay do HEAD final permanece pendente.
