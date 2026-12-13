# Plano de estabilização técnica do AgriLink — 2026-12-13

## Objetivo e limites

Estabilizar a aplicação Web antes de iniciar a evolução Mobile, alinhando frontend, backend, PostgreSQL/Supabase, migrations, segurança e testes.

Este plano não autoriza merge, deploy, DDL/DML de produção, alteração de secrets, nem execução de migration repair ou db push. Todas as consultas remotas realizadas nesta fase foram read-only.

## Estado de referência

- Repositório: TheRuralTeam/agrilinks.
- Branch: audit/marketplace-lifecycle-20261213.
- PR #130: aberto, Draft, não merged.
- Commit de referência inicial dos testes: 7667ba34bd646a6671fd54fd16aa32dca808e9ee.
- HEAD confirmado na revisão de 2026-12-13: `dc8f0edf0faf6c54c4fb01ecbd1ea6d8b1f4ebaa`.
- CI no evento `push`: success.
- CI no evento `pull_request`: success.
- Supabase clean migration replay em `push` e `pull_request`: success.
- Driver freight notification SQL em `pull_request`: success.
- Estado combinado do commit: failure exclusivamente no check `Vercel`, com a mensagem `Deployment rate limited — retry in 24 hours` (`api-deployments-free-per-day`).
- Não existe Preview confirmada para o HEAD actual. A Preview anterior Ready pertence a outro commit e não constitui evidência deste HEAD.
- Não fazer retries de deployment nem contratar plano pago para contornar o limite. Manter o PR Draft e aguardar reposição da quota gratuita.
- O catálogo remoto descrito abaixo é uma observação read-only anterior à branch; não confundir com estado pós-aplicação.

## Descoberta P0 confirmada no catálogo remoto

A consulta direta ao PostgreSQL remoto confirmou:

1. Continuam instaladas as duas assinaturas de public.submit_freight_quote: a antiga de 5 parâmetros e a atual de 11.
2. Ambas são SECURITY DEFINER e têm EXECUTE para authenticated e service_role.
3. A assinatura antiga ainda usa users.load_capacity_kg e não valida carta/veículo registados.
4. A assinatura atual ainda aceita estados diferentes de rejected nos predicados de aprovação da carta e do veículo.
5. A função private.enforce_approved_driver_freight_assignment() não existe.
6. O trigger trg_enforce_approved_driver_freight_assignment não foi encontrado em freight_loads.
7. O ledger remoto não contém as versões 20261206120000 e 20261208130000.

**Conclusão:** o teste isolado verde prova a correção dentro da fixture de CI; não prova que a proteção está instalada em produção. O transporte continua bloqueado para certificação E2E.

## Plano de trabalho

### Fase 0 — Baseline e contenção

- Manter o PR #130 aberto e em Draft.
- Não fazer merge nem deploy.
- Não executar alterações na base remota.
- Associar todos os resultados ao SHA exato.
- Distinguir resultados de CI, replay isolado, catálogo remoto e QA funcional.

### Fase 1 — Revisão técnica do PR #130

- Rever a migration de remoção da RPC antiga.
- Rever a migration do trigger de aprovação administrativa.
- Confirmar que a função atual de submissão não permite contornar a aprovação.
- Confirmar que os testes cobrem motorista aprovado, carta pendente, veículo pendente, seguro/inspeção/manutenção expirados, capacidade insuficiente e tentativa de reatribuição.
- Confirmar grants e revogações para PUBLIC, anon, authenticated e service_role.
- Corrigir documentação desatualizada e garantir que os testes permanecem estritos.

### Fase 2 — Reconciliação integral do ledger

Construir uma matriz auditável com:
- timestamp remoto;
- nome remoto;
- ficheiro Git correspondente;
- hash do conteúdo versionado;
- objetos SQL que a migration cria/altera/remove;
- evidência do estado atual desses objetos;
- dependências e ordem;
- classificação: equivalente, ausente, divergente ou ainda não determinado.

Não inferir equivalência apenas por nomes parecidos ou timestamps próximos. Identificar também ficheiros locais ausentes do ledger e versões remotas sem ficheiro correspondente.

### Fase 3 — Replay e validação isolada

- Reproduzir a sequência completa em PostgreSQL isolado.
- Aplicar migrations na ordem versionada real.
- Verificar catálogo final: funções, assinaturas, triggers, grants, RLS, constraints e índices.
- Executar testes negativos de RPC e de atribuição.
- Reexecutar CI e clean replay no mesmo SHA.
- Não usar a produção como ambiente de teste.

### Fase 4 — Plano de correção remota

- Só depois da matriz e replay aprovados, propor a sequência exata de alteração.
- Incluir pré-condições, impacto, verificação pós-aplicação e rollback.
- Não usar migration repair para declarar SQL aplicado quando o catálogo não comprova o estado correspondente.
- Não usar db push enquanto existirem divergências por explicar.
- Solicitar autorização explícita antes de qualquer alteração remota.

### Fase 5 — Contrato Web e integridade

- Inventariar páginas, hooks, serviços, RPCs, tabelas, policies e Edge Functions.
- Documentar payloads, autorização, transições, idempotência e erros.
- Remover chamadas a RPCs legadas do cliente e scripts.
- Testar RLS e privilégios negativos.
- Preservar separação entre estado comercial, financeiro e logístico.
- Proteger histórico transacional contra cascatas destrutivas.

### Fase 6 — QA funcional Web

Testar com contas distintas de comprador, fornecedor, motorista e administrador:
- pré-compra e aceitação;
- propostas e aprovação de transporte;
- intenção de pagamento e crédito bancário independente;
- recolha, GPS e modo offline;
- evidência de entrega e confirmação do comprador;
- alocações e libertação;
- notificações e histórico;
- duplicados, retries, concorrência, cancelamentos e permissões negativas.

A certificação E2E só ocorre quando as três dimensões — comercial, financeira e logística — forem verificadas separadamente.

### Fase 7 — Evolução do modelo de transporte

Depois da estabilização:
- introduzir propostas concorrentes independentes por motorista;
- aceitar uma única proposta de forma atómica;
- permitir uma operação de transporte com várias encomendas e paragens ordenadas;
- registar evidência e confirmação por encomenda/paragem;
- introduzir QR de confirmação single-use, com hash, expiração, limite de tentativas e vínculo ao comprador/encomenda;
- manter pagamentos e alocações individualizados por encomenda.

**Rateio aceite:** o custo de cada comprador será proporcional ao peso e à distância atribuível à respetiva paragem. A implementação deverá repartir os custos por segmentos da rota, distribuindo cada segmento entre as encomendas a bordo proporcionalmente ao peso, sem duplicar troços partilhados. O valor individual e a base de cálculo serão apresentados antes do pagamento; a soma dos rateios deverá reconciliar exatamente com o total da operação.

Mobile permanece fora do âmbito até à conclusão da estabilização Web.

## Gates de conclusão

| Gate | Critério de aprovação |
|---|---|
| CI | Build, TypeScript, lint e integração SQL verdes no mesmo SHA |
| Replay | Reconstrução limpa e catálogo final validado |
| Segurança | RPCs, grants, RLS e testes negativos aprovados |
| Ledger | Matriz remoto/Git reconciliada e revista |
| Produção | Plano com rollback e autorização explícita |
| Web E2E | Fluxo multiutilizador com evidência comercial, financeira e logística |

## Registo de alterações

- 2026-12-13: auditoria inicial do ciclo marketplace e catálogo remoto.
- 2026-12-13: CI, teste isolado de elegibilidade e clean replay confirmados verdes no commit 7667ba34bd646a6671fd54fd16aa32dca808e9ee.
- 2026-12-13: consulta read-only confirmou que a RPC legada continua instalada e que a função/trigger de aprovação administrativa não existem no catálogo remoto.
- 2026-12-13: registada a decisão de rateio de transporte proporcional ao peso e à distância atribuível a cada paragem.


## Inventário preliminar do ledger (2026-12-13)

Comparação da árvore Git com a lista remota:
- 270 ficheiros locais de migration.
- 254 registos no ledger remoto.
- 91 correspondências por timestamp exato.
- 51 correspondências candidatas por nome normalizado único, com timestamp diferente.
- 128 ficheiros locais sem par nominal identificado.
- 112 registos remotos sem par nominal identificado.
- 63 registos remotos sem nome descritivo.

Estes são resultados de correspondência nominal, não equivalência de conteúdo. Não significam que 128 migrations estejam por aplicar nem que 112 registos remotos sejam órfãos. O SQL histórico aplicado não está armazenado no ledger consultado. Os dois casos P0 têm confirmação adicional no catálogo: a RPC legada existe e o guard/trigger de aprovação não existem.


## Segunda passagem da reconciliação do ledger

Na árvore Git de referência (270 ficheiros) e ledger remoto (254 registos), foram encontrados:
- 91 timestamps exatos;
- 51 candidatos de correspondência nominal única;
- 128 ficheiros locais e 112 registos remotos ainda sem par nominal;
- 63 registos remotos sem nome descritivo.

179 ficheiros locais não têm timestamp igual no ledger; 51 deles têm candidato nominal único, pelo que o saldo sem par nominal é 128. Estes resultados não representam migrations pendentes: os candidatos ainda precisam de comparação semântica.

Das 78 migrations críticas sem timestamp exato, 33 têm candidato nominal único e 45 não têm candidato. O ficheiro local `20261205230617_secure_marketplace_release_and_payout_bank_details.sql` corresponde exatamente à versão remota `20261205230617`, apesar de o nome descritivo no ledger usar o prefixo histórico `20261205100100`.

### Evidência adicional do catálogo

- O gate remoto `admin_release_marketplace_allocations_after_delivery(uuid)` exige entrega confirmada por motorista e comprador, handover, evidência, pré-compra paga, intent succeeded, reconciliação bancária independente, separação de funções e exatamente três alocações reconciliadas. Isto confirma a presença da lógica de release, mas não comprova pagamento real nem E2E.
- A função remota `notify_verified_drivers_of_preorder_load()` ainda usa `users.load_capacity_kg`, sem exigir carta/veículo aprovado.
- A RPC legada de 5 argumentos continua instalada.
- A função `private.enforce_approved_driver_freight_assignment()` e o trigger correspondente continuam ausentes.

O blocker de elegibilidade é, assim, confirmado pelo comportamento instalado, não apenas pelo ledger. A auditoria continua read-only; sem DDL/DML, repair, push, deploy ou merge.


## Confirmação no HEAD atual do PR #130 — 2026-12-13

- HEAD consultado: `eb8bdd6eb4adbd70e5ef7e05a9770dfab9f26cf0`.
- `Driver freight notification SQL`: success.
- `CI`: success.
- `Supabase clean migration replay`: success.
- Check Vercel: success.
- PR #130 permanece aberto, Draft e não merged.

A nova leitura read-only do catálogo remoto confirma que a RPC antiga de cinco parâmetros continua instalada, a notificação ainda usa `users.load_capacity_kg`, a RPC de onze parâmetros ainda usa predicados diferentes de `rejected` em vez de exigir `approved`, e a função/trigger de guard de atribuição continuam ausentes. Portanto, o gate de CI está verde, mas o blocker P0 remoto mantém-se. Não houve alterações remotas.


---

## Atualização da reconciliação financeira — 2026-12-13

### Estado exato da CI e Preview

HEAD: `66cfe508520b5448cc0a1ca68ea078e341042c14`.

- Driver freight notification SQL — run `49074540109`: success.
- CI — run `49074540132`: success.
- Supabase clean migration replay — run `49074540113`: success.
- Vercel: deployment mais recente marcado `Ignored`; não tratar como Preview funcional validada.
- PR #130 continua Draft, aberto e não merged.

### Resultados semânticos dos primeiros candidatos financeiros

| Migration local | Versão remota candidata | Resultado observado |
|---|---|---|
| `20261202120000_harden_p2p_payment_catalogue_and_reconciliation.sql` | `20261202123954` | Funções e índice de reconciliação consultados presentes; efeito funcional confirmado, sem prova de hash histórico |
| `20261202130000_disable_legacy_p2p_marketplace_checkout.sql` | `20261202124339` | `create_p2p_order(uuid,text)` sem EXECUTE para anon/authenticated |
| `20261202170000_configurable_payment_recipient_workflow.sql` | `20261202154842` | Tabela, RPCs e trigger presentes; regex `\\s+` correta, suspeita inicial retirada após teste SQL corrigido |

### Regex de normalização — falso positivo retirado

O teste SQL inicial usou incorretamente um padrão com duas barras invertidas. O ficheiro Git e a função remota usam `\\s+` com uma barra, e o teste corrigido confirmou `AB 12 → AB12`. Não há defeito demonstrado nem migration necessária para esta regex. Manter testes de robustez para whitespace e concorrência como melhoria preventiva.

### Próxima sequência

1. Reconciliar migrations críticas de beneficiários, instituições e reconciliação com objetos e grants remotos.
2. Rever o fluxo de ativação tripartida dos destinatários e os respetivos locks, verificando se criação, verificação e ativação usam três atores distintos.
3. Rever migrations de intents, snapshot financeiro, reconciliação bancária e alocações.
4. Harmonizar os predicados de custódia nas RPCs de listagem, checkout e criação de intent.
5. Fechar a regra de segregação entre os atores gerais e os atores da custódia.
6. Manter a produção sem alterações até à matriz completa, replay e autorização explícita.


---

## Novo blocker KYC e revisão de separação de funções — 2026-12-13

### KYC histórico — P1

A leitura do catálogo confirmou que a UI/RPC de estado KYC devolve o caso mais recente, mas os triggers de payout e P2P aceitam a existência de qualquer caso histórico `verified`. Como a tabela permite múltiplos casos por utilizador, uma sequência `verified → rejected/review_required/expired` pode deixar o beneficiário elegível pelos triggers apesar do último resultado já não ser válido.

A correção deverá usar deterministicamente o caso mais recente por utilizador (ou por âmbito de documento definido), bloquear estados não verificados e incluir testes negativos de regressão. Não apagar nem substituir o histórico de KYC.

### Separação de funções — verificar regra completa

A ativação geral do destinatário distingue `created_by`, `verified_by` e `activated_by`. A custódia institucional tem também `custody_created_by` e `custody_verified_by`. Rever se o requisito de três atores distintos se aplica a todos os papéis combinados; a RPC de ativação observada não compara diretamente o ativador com os dois campos específicos da custódia. Classificar como revisão pendente até confirmar o requisito funcional e testar a matriz de atores.

### Limites

As tabelas privadas KYC têm RLS ativo sem policies de cliente; preservar este controlo. Nenhum dado pessoal/KYC real foi consultado. Nenhuma escrita remota foi executada.


---

## Correção KYC preparada e gates de validação — 2026-12-13

- Falso positivo da regex removido: `\\s+` é válido e normaliza whitespace no PostgreSQL.
- Confirmado defeito nos dois triggers KYC: payout e P2P podem aceitar caso histórico `verified` sem exigir que seja o caso mais recente.
- Confirmado gap adicional: o trigger payout original só cobria UPDATE, não INSERT.
- Nova migration forward-only `20261213100000_enforce_latest_kyc_status_for_beneficiary_activation.sql` e fixture/teste SQL adicionados.
- CI atualizada para executar o teste em PostgreSQL isolado, sem aplicar migrations ou dados à produção.
- O teste inclui rejeição mais recente, review_required, caso atual verified, desempate por ID e INSERT/UPDATE de payout.
- Continua pendente validar invalidar beneficiários já ativos quando uma nova verificação KYC falha; não se deve declarar a correção integral do ciclo de vida KYC antes de desenhar e testar essa revogação.


---

## Correção KYC e reconciliação de custódia — estado final desta passagem (2026-12-13)

### Migrations e testes adicionados

- `20261213100000_enforce_latest_kyc_status_for_beneficiary_activation.sql`: exige o último caso KYC como `verified`, com ordenação determinística e guard de INSERT/UPDATE de payout.
- `20261213120000_revoke_beneficiary_access_on_kyc_regression.sql`: serializa operações por utilizador, revoga P2P/payout quando o último KYC deixa de ser válido, bloqueia payouts ainda não iniciados, preserva payouts `processing` e grava evento privado.
- Testes SQL isolados cobrem casos `rejected`, `review_required`, `expired`, `pending`, ausência de caso, caso válido, empate temporal, callbacks INSERT/UPDATE, revogação, auditoria e preservação de payout em processamento.

### Gates no HEAD `13166d4d4d5f43db708350ed6c8cc84f7c1f2a3b`

- CI run `49077054733`: success.
- Clean migration replay run `49077054768`: success.
- Integração SQL (incluindo os dois testes KYC): success.
- PR event CI `49077060266`: success.
- Driver freight notification SQL `49077060312`: success.
- PR event clean replay `49077060267`: ainda em execução/por confirmar nesta atualização.
- PR #130 continua Draft, aberto e não merged.

### Pendências

1. Confirmar o resultado final do replay acionado pelo evento pull_request.
2. Harmonizar os predicados de custódia nas RPCs de listagem, resumo e criação de intent (P2).
3. Confirmar a regra de independência entre os atores gerais e os atores da custódia.
4. Completar a validação Web E2E com perfis reais de teste e evidência financeira/logística.
5. Manter produção sem alterações até autorização explícita. Mobile continua depois da Web.


---

## Gates operacionais remotos — snapshot read-only 2026-12-13

- `payment_authorized_recipients`: 4 destinatários; 2 ativos; 2 verificados no fluxo geral; 3 com custódia configurada; **0 com custódia verificada e 0 elegíveis para checkout institucional**. Isto é um blocker P0 operacional: o checkout não tem destino institucional elegível no estado atual.
- `legal_document_versions`: 1 versão draft, 0 publicadas; `legal_document_acceptances`: 0 aceites. A minuta não pode ser publicada automaticamente; requer revisão jurídica, hash validado e publicação/aceitação pelo processo autorizado.
- Consequência: clean replay/CI aprovados não significam E2E financeiro de produção. Nenhum pagamento real deve ser iniciado antes da verificação de custódia e publicação/aceitação dos termos.



---

## Terceira migration de hardening — separação de atores de custódia

A migration `20261213130000_enforce_custody_review_actor_separation.sql` adiciona constraint validada para impedir custódia marcada como verificada sem criador/verificador distintos e não nulos. O snapshot remoto encontrou zero linhas incompatíveis. O teste SQL isolado passou.

Gates do commit de código `17e8d01f2c2c1ce43333f6efad733672953bc644`:
- CI push `49077541117`: success.
- SQL integration: success.
- clean replay push `49077541145`: success.
- CI pull_request `49077544685`: success.
- Driver SQL pull_request `49077544673`: success.
- clean replay pull_request `49077544680`: ainda em execução nesta atualização.



---

## Dispatch de motoristas — migration forward-only preparada

- Nova migration: `20261213140000_enforce_approved_driver_dispatch_forward.sql`.
- Remove a RPC legada de 5 argumentos, endurece a notificação e instala guard DB-boundary para atribuição com triggers INSERT e UPDATE separados.
- Driver SQL run `49078453442`: success.
- Marketplace SQL integration e build no CI run `49078453425`: success.
- Clean migration replay run `49078453439`: em execução nesta atualização.
- A produção continua bloqueada: a migration ainda não foi aplicada remotamente; o catálogo remoto permanece com a RPC antiga e sem guard.


---

## Confirmação dos gates de código e estado do HEAD documental

No commit de código `455c70ee3b575f0cf1b1756681230c70fe990479`, CI push `49078449641`, clean replay push `49078449628`, CI pull_request `49078453425` e Driver SQL `49078453442` concluíram com success. O replay duplicado pull_request `49078453439` foi cancelado por concorrência, mas o replay push do mesmo commit foi aprovado.

No HEAD documental `4d6603132ae4236057bf7c92e5ea309cec2a3779`, CI `49078650770` e clean replay `49078650793` estão em execução; Driver SQL `49078652349` passou. Nenhuma operação remota foi executada.


---

## Beneficiários P2P — lacuna de controlos e plano de reparação

A auditoria read-only confirmou que o catálogo remoto não contém as tabelas de controlos/histórico, RPCs administrativas nem triggers da migration local `20261204100000_p2p_beneficiary_controls_and_audit.sql`. As tabelas base e campos P2P necessários existem.

Preparada migration forward-only `20261213150000_restore_p2p_beneficiary_controls_forward.sql`:
- estado de controlo privado (RLS e sem grants diretos);
- histórico append-only com proteção contra UPDATE, DELETE e TRUNCATE;
- suspensão/banimento/reativação com razão obrigatória, autorização financeira e bloqueio de auto-revisão;
- trigger de base de dados que impede reativação de beneficiário banido;
- validação explícita de ação nula/inválida.

Teste `finance_beneficiary_controls_and_confirmed_receipt.test.sql` integrado no clean replay após `supabase db reset`.

No commit de código `f184b17d0da4d0125b6dadde36302a784c0d6e76`, CI `49079078612` e clean replay `49079078555` passaram nas etapas de build/integração, replay integral, teste de beneficiários/recibos e verificação do ledger. A limpeza final da stack ainda estava em curso no último polling.

A produção permanece inalterada; esta migration exige plano e autorização explícita para aplicação remota.
