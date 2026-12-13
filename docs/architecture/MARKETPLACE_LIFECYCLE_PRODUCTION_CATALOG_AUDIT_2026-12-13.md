# Verificação read-only do catálogo Supabase — ciclo marketplace — 2026-12-13

## Limites e método

- Projeto consultado: AgriLink (`oqcrfqtlfqwrxxmsjpaf`), região `sa-east-1`, PostgreSQL 17.6.1, estado `ACTIVE_HEALTHY`.
- Consultas executadas: listagem de tabelas/migrations e SELECTs a `pg_indexes`, `pg_constraint`, `pg_trigger` e `pg_proc`.
- Todas as operações foram de leitura. Não houve DDL, DML, aplicação de migrations, criação de branch Supabase, deploy ou alteração de dados.
- As contagens de linhas são um snapshot do momento da consulta e podem mudar. Não constituem prova de execução funcional.

## Estado observado

- 96 tabelas no schema `public`.
- Última migration registada no ledger remoto: `20261212214852 chat_presence_and_attachment_limits`.
- Contagens comunicadas pelo catálogo no momento da consulta:
  - `pre_orders`: 32
  - `orders`: 0
  - `freight_loads`: 23
  - `freight_load_events`: 1
  - `freight_load_locations`: 0
  - `freight_load_location_history`: 0
  - `freight_delivery_evidence`: 0
  - `order_transaction_events`: 97
  - `payment_intents`: 0
  - `authorized_payment_reconciliations`: 0
  - `payment_allocations`: 0
  - `marketplace_payment_terms`: 3
  - `payment_authorized_recipients`: 4
  - `driver_vehicles`: 4
  - `driver_licenses`: 5

As contagens zero de evidências, intents, reconciliações e alocações significam apenas que não havia linhas nessas tabelas no snapshot consultado. Não demonstram que os fluxos estejam defeituosos, mas também não permitem afirmar que o percurso financeiro/logístico tenha sido comprovado com transações reais.

## Constraints e índices confirmados

### Transporte

- Índice único real: `freight_loads_pre_order_id_uidx` em `freight_loads(pre_order_id)`, filtrado para valores não nulos. Mantém o limite de uma carga por pré-compra.
- Índice único real: `freight_delivery_evidence_freight_load_id_key` em `freight_delivery_evidence(freight_load_id)`. Mantém o limite de uma evidência por carga.
- `freight_loads.pre_order_id` referencia `pre_orders(id)` com `ON DELETE CASCADE`.
- `freight_delivery_evidence.freight_load_id` referencia `freight_loads(id)` com `ON DELETE RESTRICT`.
- `freight_delivery_evidence.driver_id` referencia `users(id)` com `ON DELETE RESTRICT`.

### Ledger

- `order_transaction_events.pre_order_id` referencia `pre_orders(id)` com `ON DELETE CASCADE`.
- `order_transaction_events.order_id` referencia `orders(id)` com `ON DELETE CASCADE`.
- `order_transaction_events.freight_load_id` referencia `freight_loads(id)` com `ON DELETE CASCADE`.
- Portanto, o risco de perda de histórico identificado na auditoria está presente no catálogo remoto, não apenas no ficheiro de migration.

### Financeiro

- `payment_allocations.payment_intent_id` e `payment_allocations.order_id` usam `ON DELETE RESTRICT`.
- `authorized_payment_reconciliations.payment_intent_id` é único e `bank_credit_reference` é único.
- O índice de alocações impede duplicar a mesma combinação de intent, destinatário e tipo; existe também índice parcial único para comissão da plataforma por intent.

## Triggers observados

Em `pre_orders`:
- criação de carga após aceitação;
- cancelamento de carga após cancelamento da pré-compra;
- registo de eventos transacionais;
- notificações de criação/aceitação/alteração;
- consumo/libertação de reserva;
- proteção contra cancelamento durante entrega;
- validação de coordenadas e identidade.

Em `freight_loads`:
- sincronização de participantes;
- validação de evidência antes de entrega;
- validação de handover antes do trânsito;
- registo de eventos;
- notificação de motorista e fornecedor;
- email de alteração de estado;
- preservação da aprovação não bloqueante do fornecedor.

Em `payment_intents`:
- criação de alocações quando o intent passa a `succeeded`;
- bloqueio de pagamento antes da negociação do frete;
- proteção contra alteração do snapshot financeiro;
- sincronização do estado de pagamento da encomenda.

A existência de triggers não prova que todas as combinações de transições estejam corretas; cada transição e concorrência tem de ser exercitada por testes.

## Divergência do ledger de migrations

A lista remota inclui versões históricas com timestamps diferentes dos prefixos dos ficheiros versionados em Git (por exemplo, o catálogo remoto regista versões como `20261013084915` e `20261014095710`, enquanto os ficheiros atuais correspondentes têm prefixos diferentes). Esta situação já era conhecida na documentação de QA e continua a exigir reconciliação explícita.

**Não executar `db push`, reset, repair ou aplicação automática de migrations com base apenas na semelhança dos nomes.** Antes de qualquer DDL:
1. comparar cada versão remota com o ficheiro Git correspondente;
2. comparar o conteúdo efetivamente aplicado, quando recuperável, com o ficheiro versionado;
3. identificar migrations aplicadas sem ficheiro e ficheiros ausentes do ledger;
4. documentar divergências e decidir uma estratégia de replay reproduzível;
5. executar o replay apenas num PostgreSQL local/clone isolado e validar o estado final.

## Consequência para o desenho

O catálogo remoto confirma os bloqueios estruturais da auditoria estática:
- a carga continua ligada a uma única pré-compra;
- uma única proposta de motorista é representada pelos campos da carga;
- existe uma única evidência por carga;
- o QR da carga é persistente e independente da futura confirmação single-use;
- o histórico transacional tem FKs com cascade.

A evolução deverá ser aditiva e compatível:
- não remover imediatamente os campos antigos da carga;
- introduzir o novo modelo de propostas e relações carga–encomendas/paragens em paralelo;
- migrar dados existentes com mapeamento verificável;
- manter cada pagamento e alocação associado à encomenda correta;
- só retirar o fluxo antigo depois de backfill, compatibilidade, testes de concorrência e E2E aprovados.

## Resultado

**Leitura concluída**

O catálogo remoto foi consultado sem alterações. A auditoria estática e a auditoria do schema real apontam para as mesmas limitações de cardinalidade. O próximo passo seguro é reconciliar o ledger de migrations e reproduzir o schema localmente; só depois desenhar e testar a migration aditiva para propostas concorrentes e transporte agrupado.


## P0 — RPC antiga de proposta de transporte ainda executável

A inspeção de `pg_proc` no projeto remoto identificou duas assinaturas de `public.submit_freight_quote`:

1. `submit_freight_quote(uuid,text,numeric,numeric,integer,uuid,double precision,double precision,double precision,double precision,boolean)` — 11 parâmetros, `SECURITY DEFINER`, `search_path = ''`, EXECUTE concedido a `authenticated` e `service_role`.
2. `submit_freight_quote(uuid,text,numeric,numeric,integer)` — 5 parâmetros, também `SECURITY DEFINER`, `search_path = ''`, EXECUTE concedido a `authenticated` e `service_role`.

A definição efetiva da assinatura de 5 parâmetros foi lida através de `pg_get_functiondef`. Ela valida tipo de utilizador, email e capacidade legada em `users.load_capacity_kg`, mas não exige carta válida, veículo registado/ativo, estado de verificação do veículo, manutenção, inspeção, seguro, confirmação explícita de disponibilidade nem coordenadas de estrada ajustadas pelo router. A função atual de 11 parâmetros implementa esses controlos.

O repositório contém `supabase/migrations/20261206120000_notify_drivers_using_registered_vehicle_capacity.sql`, que revoga e remove explicitamente a assinatura de 5 parâmetros. **A versão `20261206120000` não consta da lista de migrations registadas no projeto remoto**. O catálogo confirma, portanto, que a migration corretiva existe em Git, mas a RPC antiga continua instalada e executável na base remota.

### Risco

Um utilizador autenticado que invoque diretamente a assinatura antiga pode tentar submeter uma proposta sem passar pelos controlos de veículo/carta da RPC atual. A UI chamar apenas a versão nova não elimina a superfície de ataque, porque a função antiga continua exposta através de RPC.

### Tratamento obrigatório

- Classificação: **P0 — bloquear certificação do fluxo de transporte**.
- Não chamar a RPC antiga na aplicação nem em scripts.
- Não aplicar migrations em produção até reconciliar o ledger e o conteúdo aplicado.
- Preparar teste SQL negativo que confirme que `to_regprocedure('public.submit_freight_quote(uuid,text,numeric,numeric,integer)')` devolve NULL após a correção e que a assinatura de 11 parâmetros permanece disponível apenas para os papéis previstos.
- Reproduzir a migration em PostgreSQL local/clone isolado e executar os testes de veículo/carta antes de propor aplicação remota.
- A correção deve ser aplicada de forma controlada após validação do ledger; não criar uma segunda migration concorrente que repita a remoção sem confirmar o estado efetivo.

## RLS e privilégios observados

- `freight_loads` tem SELECT para utilizadores autenticados com políticas para cargas disponíveis e participantes; a escrita direta observada para `authenticated` inclui INSERT, mas não UPDATE/DELETE. As alterações do ciclo devem continuar a passar por RPCs autorizadas.
- `freight_delivery_evidence` e `order_transaction_events` concedem SELECT a `authenticated` com políticas de participantes/administração.
- `payment_allocations` e `payment_intents` concedem SELECT com políticas de participante/administração; não foi observado INSERT/UPDATE direto para `authenticated` na listagem de grants consultada.
- A RPC de QR `get_freight_load_qr_details(text)` é `SECURITY DEFINER`, tem EXECUTE para `authenticated` e `search_path = public, pg_temp`. A assinatura verifica identidade/participação, mas o `search_path` deve entrar na revisão de hardening e ser comparado com a migration efetivamente aplicada.
- As duas assinaturas de `submit_freight_quote` têm `search_path = ''`; o problema P0 da assinatura antiga é a ausência de validações atualizadas e a exposição por EXECUTE, não um search_path inseguro.

## Capacidade de execução local nesta sessão

Foi verificado o ambiente de execução disponível nesta sessão: não existe checkout local do repositório, nem executáveis `docker`, `supabase` ou `psql`. Por isso, não é possível afirmar que o replay foi executado localmente neste ambiente. O acesso ao catálogo remoto foi exclusivamente read-only.

Não será criada uma Supabase Development Branch sem confirmação do custo, pois pode consumir compute/recursos faturáveis. A alternativa segura é preparar a migration e os testes na branch Git, executar CI/replay isolado através de workflow aprovado e, quando existir checkout local com Docker/Supabase CLI, repetir o procedimento localmente. Até essa execução, o estado será marcado como **pendente**, nunca como aprovado.


## Regressão automatizada adicionada à CI (histórico da alteração)

A análise do workflow `.github/workflows/ci.yml` confirmou que o teste `supabase/tests/driver_load_notifications.test.sql` não era executado no job de integração SQL, apesar de verificar a remoção da RPC legada. Foi atualizado o workflow nesta branch para:
1. criar a base isolada `driver_notifications`;
2. carregar `driver_load_notifications_fixture.sql`, que instala deliberadamente a RPC antiga de 5 parâmetros;
3. executar `20261206120000_notify_drivers_using_registered_vehicle_capacity.sql`;
4. executar `driver_load_notifications.test.sql`, que falha se a RPC antiga permanecer e verifica os critérios de elegibilidade do motorista.

Esta alteração adicionou cobertura automatizada ao GitHub Actions. Na altura da redação inicial, a execução ainda estava pendente. A execução posterior no commit 7667ba34bd646a6671fd54fd16aa32dca808e9ee passou (CI run 49073036936 e driver SQL run 49073036916). Não altera o Supabase remoto.


## Correção da falha CI #130 — predicados de aprovação (2026-12-13)

A primeira execução do novo teste isolado falhou na asserção de exatamente uma notificação elegível. A causa foi localizada na função `notify_verified_drivers_of_preorder_load()`:

- a licença era considerada válida com `verification_status <> 'rejected'`;
- o veículo era considerado válido com `verification_status <> 'rejected'`.

Essas condições também aceitavam estados intermédios, como `pending_review`, contrariando o critério de elegibilidade e permitindo notificar motoristas/documentos ainda não aprovados.

Correção aplicada na branch do PR #130:
- licença: exigir `verification_status = 'approved'`;
- veículo: exigir `verification_status = 'approved'`.

A fixture já contém casos negativos para licença pendente, veículo pendente e seguro expirado. Com os predicados estritos, apenas o motorista com licença e veículo aprovados deve receber a notificação. A correção foi gravada no commit `12a7184f200eae76c5a2308193f14c08f5faf635`.

**Estado histórico atualizado:** a correção foi confirmada pela execução posterior da CI no commit 7667ba34bd646a6671fd54fd16aa32dca808e9ee (run 49073036936). Não houve qualquer alteração no Supabase remoto. O catálogo remoto continua a apresentar o blocker P0 documentado no aditamento seguinte.


---

## Aditamento de segurança P0 — verificação direta do estado remoto (2026-12-13)

### Método e âmbito

Foram consultados em modo exclusivamente read-only o ledger remoto, pg_proc/pg_get_functiondef, to_regprocedure e pg_trigger. Não houve DDL, DML, alteração de ledger, deploy ou mudança de dados.

### Resultado efetivo

1. A assinatura legada public.submit_freight_quote(uuid,text,numeric,numeric,integer) continua instalada.
2. A assinatura atual de 11 parâmetros também continua instalada.
3. Ambas são SECURITY DEFINER, usam search_path = '' e têm EXECUTE concedido a authenticated e service_role.
4. A RPC antiga continua a confiar em users.load_capacity_kg e não seleciona carta nem veículo registado.
5. A RPC de 11 parâmetros ainda usa verification_status <> 'rejected' para carta e veículo. Isoladamente, isso não significa aprovação administrativa estrita.
6. to_regprocedure('private.enforce_approved_driver_freight_assignment()') devolveu NULL.
7. Não foi encontrado o trigger trg_enforce_approved_driver_freight_assignment nem trigger que invoque essa função em freight_loads.
8. O ledger remoto consultado não contém as versões 20261206120000 e 20261208130000.

### Consequência

A proteção de atribuição definida em 20261208130000_require_approved_driver_dispatch.sql não está presente no catálogo remoto observado. A RPC legada continua executável e a RPC atual, sem o trigger, não demonstra o requisito de aprovação estrita.

**Classificação: P0 — bloquear certificação do transporte e qualquer afirmação de que a elegibilidade de motoristas está protegida em produção.**

### Relação entre migrations e testes

- 20261206120000_notify_drivers_using_registered_vehicle_capacity.sql remove a assinatura legada de 5 parâmetros e endurece a seleção de motoristas notificados.
- 20261208130000_require_approved_driver_dispatch.sql cria a função privada e o trigger que bloqueiam atribuições sem carta e veículo aprovados, além de endurecer notificações.
- supabase/tests/driver_load_notifications.test.sql testa remoção da RPC antiga, elegibilidade de notificações e atribuições positivas/negativas.
- A fixture de CI instala deliberadamente a RPC antiga, executa ambas as migrations e corre o teste. Este cenário isolado não prova aplicação na base remota.

### Estado CI associado ao commit auditado

Commit: 7667ba34bd646a6671fd54fd16aa32dca808e9ee.

- Driver freight notification SQL run 49073036916: success.
- CI run 49073036936: success.
- Supabase clean migration replay run 49073036996: success.

Estes resultados confirmam o comportamento do cenário isolado e a reconstrução limpa do schema versionado. Não substituem a evidência read-only do catálogo remoto.

### Próximos passos obrigatórios

1. Produzir a matriz completa entre todos os ficheiros locais de migration e todas as versões do ledger remoto, identificando nomes, timestamps, dependências, conteúdo equivalente e lacunas.
2. Determinar se alguma migration posterior aplicou parte do conteúdo das migrations ausentes sob outra versão. A ausência do timestamp não prova, isoladamente, ausência de cada instrução; a inspeção do catálogo confirmou, contudo, a ausência da função e do trigger de proteção.
3. Rever migrations e testes com o schema real, incluindo permissões, estados de aprovação, concorrência e idempotência.
4. Reproduzir a sequência de correção em PostgreSQL isolado.
5. Preparar plano de aplicação controlada e rollback. Não executar db push, migration repair, DDL ou DML remoto sem revisão e autorização explícita.

### Decisão de produto — rateio do transporte em cargas agrupadas

Foi aceite como princípio que o custo de transporte por comprador seja proporcional ao peso transportado e à distância atribuível à respetiva paragem, com o valor individual apresentado antes do pagamento.

Para não cobrar duas vezes os troços partilhados, a implementação deverá calcular o rateio por segmentos da rota: em cada segmento, distribuir o custo entre as encomendas efetivamente a bordo proporcionalmente ao respetivo peso; somar a parcela de cada encomenda ao longo dos segmentos percorridos. O total das parcelas tem de reconciliar exatamente com o preço total da operação, com regra explícita para arredondamentos. O comprador deve ver o valor individual e a base de cálculo antes de confirmar o pagamento. Cada parcela permanece associada à sua encomenda, intent e alocação financeira.


## Inventário preliminar do ledger vs. Git (2026-12-13)

Foi consultada a árvore completa do repositório no commit cdcef4bacc792c8954f257f4af0bba809c444fa0 e comparada com a lista de migrations remotas devolvida pelo Supabase:

- Ficheiros locais em supabase/migrations: 270.
- Registos no ledger remoto: 254.
- Correspondências por timestamp exato: 91.
- Correspondências candidatas por nome normalizado único, com timestamp diferente: 51.
- Ficheiros locais sem correspondência exata nem candidato único por nome: 128.
- Registos remotos sem correspondência exata nem candidato único por nome: 112.
- Registos remotos sem nome descritivo: 63.

**Estes números são um inventário de correspondência nominal, não uma reconciliação semântica.** Os 51 pares por nome são apenas candidatos; não provam que o SQL aplicado seja idêntico ao ficheiro atual. Os itens sem correspondência também não podem ser automaticamente classificados como migrations pendentes ou órfãs: vários históricos usam timestamps renomeados, nomes UUID ou ficheiros removidos/reestruturados.

Dois casos têm evidência adicional direta e são bloqueadores P0:

| Ficheiro Git | Versão no ledger | Estado do catálogo |
|---|---|---|
| 20261206120000_notify_drivers_using_registered_vehicle_capacity.sql | Ausente | RPC legada de 5 parâmetros ainda existe |
| 20261208130000_require_approved_driver_dispatch.sql | Ausente | Função guard e trigger de atribuição não existem |

A próxima etapa da reconciliação é resolver os 128 ficheiros locais e 112 registos remotos sem par nominal, começando pelos migrations de produção que afetam pagamentos, transporte, segurança, RLS e histórico. A correspondência exige comparação de conteúdo quando disponível e verificação dos objetos resultantes no catálogo. Não usar repair/push para preencher lacunas automaticamente.
