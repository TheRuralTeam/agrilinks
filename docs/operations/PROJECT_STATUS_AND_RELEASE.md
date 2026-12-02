# Estado operacional e plano de release

## Estado actual do ciclo financeiro/P2P — 02-12-2026

A validação foi feita em clone isolado e a leitura de produção foi read-only. O replay das migrations financeiras/P2P e cinco testes SQL passaram no clone, mas o ledger local/remoto ainda tem quatro divergências de mesmo ID e 87 correspondências candidatas sob timestamps diferentes por reconciliar. Em produção, a tabela/função de configuração do gate manual não existe e o RPC legado de criação de pedido está sem execução para `authenticated`; portanto, o checkout P2P não está operacional. Não houve escrita, `db push`, `migration repair`, transferência ou deployment. Não avançar para produção até cumprir o handoff de [reconciliação P2P](P2P_PRODUCTION_RECONCILIATION_HANDOFF_2026-12-02.md).

> Documento de acompanhamento. Actualizar sempre que uma tarefa muda de estado. O estado abaixo reflecte evidências disponíveis em 27-11-2026; não substitui testes no ambiente real.

## Estado confirmado / reportado

| Área | Estado | Evidência / limite |
|---|---|---|
| Pré-compras — backend | Migration reportada como aplicada no Supabase de produção | Migration versionada em `supabase/migrations/20261126180000_supplier_preorder_inbox.sql`; verificação anterior reportou política, trigger, Realtime e backfill. Revalidar antes de nova operação |
| Pré-compras — frontend | Integrado na `main` via PR #79 | [PR #79](https://github.com/TheRuralTeam/agrilinks/pull/79); [commit de integração](https://github.com/TheRuralTeam/agrilinks/commit/680934a2df90a2bbb7b5a6faf98f0014f298098f) |
| Pré-compras — produção E2E | Pendente | Falta confirmar fornecedor recebe, visualiza e responde a pedido na aplicação publicada |
| Gestão de entregas Admin | Alterações integradas na `main` segundo histórico de commits | Exige teste funcional e revisão de permissões |
| Compromisso/manutenção motorista | Alterações e migrations no repositório | Confirmar migration aplicada e validação no servidor; não confiar apenas no bloqueio da UI |
| Distância OSRM/snapped points | Correcções integradas segundo histórico | Repetir cenários rurais e limites |
| Tracking GPS | Auditoria estática da branch concluída em 27-11-2026; integração bloqueada até isolamento do escopo | Branch `feat/buyer-live-tracking-supplier-handover-receipt` está 113 commits à frente e 19 atrás de `main` e inclui alterações financeiras/checkout. Foram identificados bloqueios no início automático, fim do tracking no mapa e limites da fila offline. Ver [auditoria](TRACKING_BRANCH_AUDIT_2026-11-27.md). Testes Android físicos e E2E continuam pendentes |
| Vercel Production | Deployments recentes da `main` confirmados como `Ready` | A feature desta branch ainda não está visível em produção; falta registar SHA/URL exactos e validar os fluxos no domínio publicado |
| README/documentação | Índice e runbooks em construção | Este commit adiciona documentação operacional complementar |

## Dependências externas

### Acesso Vercel
O projecto `agrilink` está sob a equipa Vercel `agrilink-s-projects`. O utilizador que administra essa equipa deve:
1. Confirmar ligação ao repositório `TheRuralTeam/agrilinks`.
2. Confirmar Production Branch = `main`.
3. Consultar Build Logs do deployment Production com erro.
4. Rever a regra Ignored Build Step; não a remover sem perceber a intenção.
5. Criar novo deployment a partir do HEAD actual de `main`.
6. Partilhar URL, SHA, estado final e logs de build.

A conta ChatGPT/integração sem autorização na equipa não consegue criar deployment nem consultar detalhes privados. Não contornar esta limitação criando um projecto Vercel alternativo.

## Branch de integração isolada criada — 27-11-2026

Foi criada a branch `feat/integrate-driver-gps-tracking` directamente a partir do HEAD de `main` (`1047e14c009fa8b12af1e42edefc59be457fc7fe`). A branch de origem `feat/buyer-live-tracking-supplier-handover-receipt` não foi integrada. A branch nova começa limpa, sem portar ainda código ou migrations da origem. O plano e os critérios estão em [ISOLATED_TRACKING_INTEGRATION.md](ISOLATED_TRACKING_INTEGRATION.md). A criação foi confirmada; implementação e QA continuam pendentes.

## Ordem de execução

1. **Resolver produção Vercel:** corrigir build ou regra de ignore; publicar HEAD de main.
2. **Validar pré-compras E2E:** comprador cria; fornecedor recebe notificação; pedido aparece; fornecedor aceita/rejeita; comprador vê estado.
3. **Validar regressões de marketplace e autenticação.**
4. **Prioridade actual — tracking GPS:** rever a branch `feat/buyer-live-tracking-supplier-handover-receipt` face à `main`; confirmar evento de recolha, autorização por entrega, estados do mapa, fila offline, sincronização idempotente, migrations/RLS e consumo de bateria.
5. Testar em Android real: rede estável/intermitente, modo avião, GPS desligado, segundo plano, permissões e reinício.
6. Integrar tracking apenas após revisão do diff e QA; depois publicar e validar E2E em Production.
7. Validar Admin/entregas/manutenção/rotas com perfis reais.
8. Actualizar este documento e README com os SHAs e resultados observados.

## Registo de release

Preencher para cada publicação:

| Campo | Valor |
|---|---|
| Data/hora (UTC) | Pendente |
| Ambiente | Production |
| Branch | `main` |
| Commit SHA | Pendente — usar HEAD no momento do deploy |
| URL do deployment | Pendente |
| Estado Vercel | Pendente |
| Build logs | Pendente |
| Smoke tests | Pendente |
| E2E comprador-fornecedor | Pendente |
| Responsável que confirmou | Pendente |

## Regras para status

Não usar “resolvido”, “publicado” ou “funcional em produção” apenas porque:
- existe um commit;
- um PR foi merged;
- uma migration existe no repositório;
- um Preview está Ready;
- um check genérico do GitHub está verde.

Exigir a evidência correspondente ao ambiente e ao fluxo em questão.


## Auditoria e execução do ciclo completo de compra, pagamentos e entrega — 29-11-2026

Foi criada a branch isolada `feat/complete-purchase-delivery-lifecycle` a partir da `main`. A auditoria inicial read-only identificou: destinatário bancário oficial inactivo/não verificado; registry automática sem adaptadores e provedores desactivados; política `Authenticated can view freight loads` com `USING (true)`; liquidação actual limitada ao frete e dependente de `driver_delivery_confirmed_at`; tabela `payment_allocations` sem registos no snapshot; tracking mobile/web com contratos diferentes. Também foram identificadas PRs abertas #68, #75, #77 e #80 que devem ser revistas e integradas selectivamente, nunca em bloco.

**Decisão confirmada para a primeira fase:** transferência manual para beneficiário AgriLink autorizado, seguida de reconciliação independente do crédito bancário por um revisor que não seja o comprador. Não activar cobranças automáticas de marketplace nesta fase. O comprovativo do comprador não marca o pagamento como concluído. A integração automática fica para fase posterior, após contrato bancário, sandbox e validação.

**Produção:** nenhuma alteração de dados, schema, policies, Edge Functions, configurações ou deployment foi executada nesta etapa. O relatório detalhado, evidências e sequência de implementação estão em [PURCHASE_TO_DELIVERY_AUDIT_2026-11-29.md](PURCHASE_TO_DELIVERY_AUDIT_2026-11-29.md).

**Bloqueios antes de qualquer activação:** validar o beneficiário bancário oficial por processo independente; corrigir a exposição de cargas e provar migrations, alocações e payouts em ambiente isolado. A integração automática depende ainda de contrato/API e sandbox bancário. Acesso Vercel continua dependente da equipa `agrilink-s-projects`.

### Hardening financeiro P0 — 30-11-2026

Nesta branch foi proposta uma migration para comissão fixa de 10% sobre produtos, comissão de frete configurável por operação entre 8% e 10%, snapshot financeiro imutável, reconciliação bancária estruturada e ledger derivado desse snapshot. O checkout de marketplace por gateway automático foi desactivado; o caminho da primeira fase é transferência manual e revisão independente. A migration não foi aplicada nem testada numa base isolada, e não houve alteração de produção.

Validações locais executadas: TypeScript estrito, lint, 107 testes Vitest, auditoria dos nomes das migrations e `git diff --check`. Falta validar SQL e corrida/idempotência numa base que reproduza o schema Supabase; rever/corrigir a RLS ampla de `freight_loads`; validar destinatário e payout em sandbox/ambiente isolado; só depois planear integração e deployment.


### Ledger de pagamentos bancários reconciliado — 29-11-2026

As oito migrations de destinatários oficiais já aplicadas no Supabase (`20261125082808` a `20261125085228`) foram repostas no Git nesta branch, sem reexecução no banco. As versões `20261125091000` e `20261125091800` não constam no ledger remoto observado e não foram consideradas aplicadas. O gate de duas pessoas da segunda versão contém falhas de vinculação de identidade e IP e não será implantado como está.


### Evidências e alocações importadas para revisão isolada — 29-11-2026

Foram portadas para esta branch, sem aplicação ao Supabase, as migrations `20261123120000_purchase_delivery_evidence.sql` e `20261123160000_marketplace_payment_allocations_and_release.sql`, bem como os respectivos fixtures e testes SQL. O objectivo é rever e corrigir o fluxo de prova de entrega, retenção de parcelas do fornecedor/motorista/comissão e libertação após confirmação do comprador. Ainda não estão validadas contra a produção nem prontas para merge.

A segunda passagem identificou mais bloqueios: nenhuma das seis cargas tem cotação aprovada; o checkout e a criação da intenção não verificam esse estado, embora o trigger de alocação o exija; a moeda logística está em `Kz` e as intenções/alocações em `AOA`; a função de confirmação manual usa `has_role('admin')` em vez da permissão de gestão de pedidos; a expiração do comprovativo tenta actualizar e lançar excepção na mesma transacção; e a app mobile chama uma Edge Function `create-order-payment` inexistente e usa o provider ID `multicaixa_reference`, ausente da tabela de provedores.

A simulação `previewPayment` do mobile foi localizada e o seu botão está protegido por `__DEV__`; ainda assim, o fluxo de produção mobile não pode ser activado até usar o mesmo contrato de checkout web e passar build/teste Android.


### Estado da revisão automatizada — PR #90

A branch `feat/complete-purchase-delivery-lifecycle` está 24 commits à frente e 0 atrás de `main`, com 17 ficheiros alterados. A PR [#90](https://github.com/TheRuralTeam/agrilinks/pull/90) permanece **Draft**. O check Vercel associado ao Preview reportou `success`; o workflow CI do GitHub está em execução no momento desta actualização. Isto não representa deployment Production nem validação funcional do ciclo completo.
