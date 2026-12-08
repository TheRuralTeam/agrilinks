# AgriLink — revisão de separação PR #107 / PR #108

**Data:** 2026-12-08  
**Repositório:** `TheRuralTeam/agrilinks`  
**Referência QA:** `audit/clean-replay-main-20261206`  
**PR de reconstrução:** [#107](https://github.com/TheRuralTeam/agrilinks/pull/107)  
**PR funcional Web:** [#108](https://github.com/TheRuralTeam/agrilinks/pull/108)

## 1. Decisão de escopo

Manter dois fluxos independentes:

- **PR #107 — QA/reconstrução:** cadeia histórica de migrations, baselines em falta, compatibilidade de replay, testes e documentação. Não é uma entrega de produto nem uma migration bundle pronta para produção.
- **PR #108 — Web/dispatch de motoristas:** visibilidade/paginação das cargas, actualização do marketplace e notificação de motoristas. É a PR funcional a rever para a Web.

Não fazer merge de #107. Não promover baselines de reconstrução para produção sem reconciliação objecto a objecto com o catálogo e ledger reais.

## 2. Evidência do escopo observado

Na revisão de 2026-12-08:

- PR #107: 40 ficheiros alterados; inclui workflow de replay, documentação, tipos, página Web, migrations históricas e testes SQL.
- PR #108: 5 ficheiros alterados; contém a fatia funcional de dispatch, workflow SQL isolado, migration e fixtures/testes.
- PR #108 tem 9 commits próprios e, na comparação consultada com `main`, estava 6 commits atrás. Deve ser actualizada/revalidada contra o `main` actual antes da decisão de integração.
- PR #107 contém cópias da alteração Web de `ProximasCargas.tsx`, da migration de notificações e de testes que também pertencem à PR #108. A cópia da migration em #107 não é equivalente à versão de #108: a versão de #108 também revoga e remove a assinatura legada de `submit_freight_quote(uuid,text,numeric,numeric,integer)`, e o respectivo teste verifica essa remoção.
- A alteração da página em ambas as PRs corrige o filtro antes da paginação e ordena/pagina os resultados. A implementação de #108 é a referência funcional mais completa, por estar acompanhada pelo workflow dedicado e pelos testes da remoção da RPC legada.

## 3. Matriz de propriedade

| Componente | PR proprietária | Tratamento |
|---|---|---|
| Baselines e reconstrução de migrations | #107 | Manter isolado para QA; validar origem e equivalência antes de qualquer promoção |
| Workflow de replay limpo | #107 | Manter; evidência de replay apenas para o commit testado |
| Handoff e relatório de replay | #107 | Manter e actualizar com cada resultado |
| `ProximasCargas.tsx` — filtro/paginação Web | #108 | Evitar integrar cópias concorrentes |
| Migration de dispatch/notificações | #108 | Rever segurança e dependências antes do merge |
| Fixture e teste SQL de notificações | #108 | Manter como teste isolado, sem confundir com replay integral |
| Workflow SQL de dispatch | #108 | Manter como gate funcional dedicado |

## 4. Bloqueio de segurança encontrado na revisão de dispatch

A migration `20261126180102_driver_vehicle_registration.sql` define os estados `pending_review`, `approved` e `rejected` para licenças e veículos. A revisão da implementação funcional encontrou condições que apenas excluem `rejected`:

- A notificação de motoristas em `notify_verified_drivers_of_preorder_load()` aceita licença e veículo em `pending_review`.
- A página Web considera a licença pronta quando o estado é diferente de `rejected`.
- As RPCs `submit_freight_quote` e `accept_freight_load` também permitem estados pendentes, segundo a migration de registo de veículos.

Assim, um registo ainda não aprovado pode ser tratado como elegível. Isto é inconsistente com a semântica de revisão administrativa e com a designação de motorista verificado.

**Gate recomendado antes do merge de #108:** exigir `verification_status = 'approved'` de forma consistente na notificação, na interface e nas RPCs de cotação/aceitação; acrescentar testes negativos para licença pendente, veículo pendente, licença rejeitada, veículo rejeitado e documentos expirados. A alteração deve ser feita numa migration forward nova e testada, não reescrevendo uma migration já aplicada em produção.

## 5. Risco de desempenho Web a validar

A alteração de `fetchLoads` acumula páginas de 500 registos num array até receber uma página incompleta. Para motoristas existe filtro de cargas disponíveis/atribuídas; para outros perfis a consulta não aplica filtro equivalente. Antes do merge, confirmar o volume real e os perfis que usam esta página. Se houver histórico elevado, preferir paginação incremental na interface e limites de consulta por perfil em vez de carregar todo o histórico de uma só vez.

## 6. Gates de validação

### PR #107 — reconstrução
- [ ] Replay limpo duas vezes no mesmo commit candidato.
- [ ] Ledger final completo e sem divergências.
- [ ] Revisão de cada baseline contra a origem autoritativa.
- [ ] Comparação do schema reconstruído com produção, sem escrita em produção.
- [ ] CI e testes SQL verdes no mesmo commit.
- [ ] Nenhuma alteração financeira/logística real.

### PR #108 — entrega Web
- [ ] Actualizar branch contra o `main` actual e resolver divergências sem misturar #107.
- [ ] Corrigir o gate de aprovação de licença e veículo em UI, notificação e RPCs.
- [ ] Testes positivos e negativos para estados de revisão e validade documental.
- [ ] Confirmar paginação e custo de consulta por perfil.
- [ ] Workflow SQL dedicado e CI geral verdes no head final.
- [ ] Replay limpo da cadeia que inclui a migration forward final.

## 7. Limites operacionais

- Nenhum merge foi executado nesta revisão.
- Nenhuma migration foi aplicada ao Supabase de produção.
- Nenhum ledger, pagamento, allocation, beneficiário ou saldo foi alterado.
- Não executar `db push`, `migration repair` ou DDL em produção como parte desta separação.
- A validação de replay isolado não certifica equivalência do schema nem o fluxo E2E financeiro/logístico.
- A prioridade permanece Web; Mobile continua fora do escopo desta entrega.

## 8. Próxima sequência

1. Corrigir e testar o gate de aprovação de motorista na PR #108.
2. Actualizar #108 contra `main` e repetir todos os gates.
3. Manter #107 como artefacto de reconstrução até completar a reconciliação de schema/ledger.
4. Só então decidir a integração da entrega Web, separadamente da promoção de migrations QA.
