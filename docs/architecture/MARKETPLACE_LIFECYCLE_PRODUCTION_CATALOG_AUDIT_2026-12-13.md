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


## Segunda passagem da reconciliação — classificação por timestamp e nome (2026-12-13)

Árvore Git consultada no commit `3564e997cf423936a8933b02a272d270b249b429`; ledger remoto consultado novamente no mesmo projeto.

| Métrica | Resultado |
|---|---:|
| Ficheiros locais | 270 |
| Registos remotos | 254 |
| Correspondências exatas por timestamp | 91 |
| Correspondências candidatas por nome normalizado único | 51 |
| Ficheiros locais ainda sem par nominal | 128 |
| Registos remotos ainda sem par nominal | 112 |
| Registos remotos sem nome descritivo | 63 |

**Nota de metodologia:** 179 ficheiros locais não têm timestamp igual no ledger (270 - 91). Desses, 51 têm um candidato único por nome normalizado, restando 128 sem par nominal. O mesmo critério deixa 112 registos remotos sem par nominal. Estes números não identificam migrations pendentes: os pares por nome continuam a exigir comparação semântica do SQL e validação dos objetos.

### Migrations críticas com candidato nominal

Das 78 migrations locais críticas sem timestamp exato, 33 têm um candidato remoto único pelo nome normalizado. Exemplos relevantes:

| Ficheiro local | Candidato no ledger remoto | Classificação |
|---|---|---|
| `20261202120000_harden_p2p_payment_catalogue_and_reconciliation.sql` | `20261202123954` — `harden_p2p_payment_catalogue_and_reconciliation` | Candidato, conteúdo por validar |
| `20261202130000_disable_legacy_p2p_marketplace_checkout.sql` | `20261202124339` — `disable_legacy_p2p_marketplace_checkout` | Candidato, conteúdo por validar |
| `20261202170000_configurable_payment_recipient_workflow.sql` | `20261202154842` — `configurable_payment_recipient_workflow` | Candidato, conteúdo por validar |
| `20261014110000_driver_accept_load_pickup_and_gps_workflow.sql` | `20261014090931` — `driver_accept_load_pickup_and_gps_workflow` | Candidato, conteúdo por validar |
| `20261014170000_fix_ambiguous_id_submit_freight_quote.sql` | `20261014095710` — `fix_ambiguous_id_submit_freight_quote` | Candidato, conteúdo por validar |

As restantes migrations críticas sem timestamp exato e sem candidato nominal único incluem as baselines de pré-compra/encomendas, checkout e settlement, reconciliação financeira, alocações e release, evidência de entrega, beneficiários P2P, proteção de RPCs e as duas migrations de elegibilidade de motorista. Cada uma precisa de investigação por objetos e conteúdo; não se deve aplicar automaticamente.

### Correção de interpretação sobre a migration de payout

O ficheiro local de proteção de payout é `20261205230617_secure_marketplace_release_and_payout_bank_details.sql`. A versão `20261205230617` existe no ledger remoto, embora o nome descritivo remoto conserve o prefixo histórico `20261205100100_secure_marketplace_release_and_payout_bank_details`. Portanto, este item tem correspondência exata por timestamp; não deve ser listado como migration ausente. O catálogo remoto também contém as tabelas de payout e as funções administrativas relacionadas.

## Verificação adicional do catálogo financeiro e de transporte

### Gate de libertação financeira — evidência positiva

A definição remota de `admin_release_marketplace_allocations_after_delivery(uuid)` foi lida através de `pg_get_functiondef`. A função exige, antes de libertar as três alocações:

- carga em estado `delivered`, com fornecedor, motorista e comprador;
- confirmação de entrega do motorista, confirmação de recebimento do comprador, handover do fornecedor, pickup do motorista e registo de evidência associado à carga;
- pré-compra ligada em estado aceite/concluído e com `payment_status = 'paid'`;
- intent `succeeded`, com snapshot financeiro, referência de pagamento e reconciliação bancária independente correspondente;
- montante, moeda, destinatário, referência de transferência e crédito bancário coerentes com o snapshot;
- separação de funções entre o revisor da reconciliação e o administrador que liberta;
- exatamente três alocações bloqueadas (seller, driver, platform_fee), com montantes e soma reconciliados;
- retry idempotente se as três já estiverem disponíveis; bloqueio de estados parciais.

A função está instalada como `SECURITY DEFINER` com `search_path = ''`. O catálogo mostra EXECUTE para `authenticated` e `service_role`; a autorização funcional depende de `assert_payment_admin()`, cuja implementação e grants continuam a integrar a revisão de segurança.

Esta evidência confirma a presença do gate de libertação no catálogo; não prova um pagamento real, reconciliação bancária real ou E2E de produção.

### Nova confirmação do blocker P0 de elegibilidade do motorista

A função remota `notify_verified_drivers_of_preorder_load()` foi lida integralmente. A definição ainda filtra por `users.load_capacity_kg` e não exige carta aprovada nem veículo registado/aprovado. A assinatura antiga de cinco parâmetros de `submit_freight_quote` continua instalada. A função privada `private.enforce_approved_driver_freight_assignment()` e o trigger correspondente continuam ausentes.

Isto reforça que as migrations locais `20261206120000` e `20261208130000` não estão refletidas no catálogo remoto observado. O risco não é apenas uma lacuna de timestamp: o comportamento efetivo da função de notificação e a existência da RPC legada confirmam a regressão.

### Estado da auditoria

- Consultas executadas: exclusivamente leitura do ledger, catálogo, definições de funções, triggers e colunas.
- Nenhum dado de negócio foi lido em detalhe ou alterado nesta passagem.
- Nenhum DDL/DML, migration repair, db push, deploy ou merge foi executado.


## Confirmação pós-CI no HEAD atual do PR #130 — 2026-12-13

Após o PR #130 apresentar todas as verificações verdes, foi repetida a leitura do catálogo remoto e consultado o estado do próprio PR.

- HEAD do PR: `eb8bdd6eb4adbd70e5ef7e05a9770dfab9f26cf0`.
- GitHub Actions no HEAD: `Driver freight notification SQL`, `CI` e `Supabase clean migration replay` concluídos com `success`.
- Check Vercel associado ao HEAD: `success`.
- PR permanece aberto, Draft e não merged.
- Nenhuma migration, DDL, DML, repair, push ou deploy foi executado nesta confirmação.

### Comparação direta das definições remotas

A leitura integral de `pg_get_functiondef` confirmou novamente:

1. `notify_verified_drivers_of_preorder_load()` ainda usa `users.load_capacity_kg`; não consulta `driver_licenses` nem `driver_vehicles`. O comportamento remoto continua divergente do ficheiro `20261206120000_notify_drivers_using_registered_vehicle_capacity.sql`.
2. A assinatura de cinco parâmetros `submit_freight_quote(uuid,text,numeric,numeric,integer)` continua instalada e executável por `authenticated`; a definição usa a capacidade legada do perfil.
3. A assinatura de onze parâmetros também está instalada. A definição ainda contém predicados `verification_status <> 'rejected'` para licença e veículo; isso não equivale a exigir `approved`.
4. `private.enforce_approved_driver_freight_assignment()` continua ausente e o trigger `trg_enforce_approved_driver_freight_assignment` não existe em `freight_loads`.
5. O trigger de notificação atualmente instalado continua ligado à função legada descrita no ponto 1.

### Classificação desta passagem

| Item | Estado |
|---|---|
| Migration local `20261206120000` | **Ausente/divergente confirmado pelo comportamento** |
| Migration local `20261208130000` | **Ausente/divergente confirmado pelo catálogo** |
| RPC legada de 5 parâmetros | **P0 — continua exposta** |
| RPC atual de 11 parâmetros | **P0 — aprovação não estrita na própria RPC; falta guard DB** |
| Notificação de motoristas | **P0 — ainda usa capacidade legada** |
| CI e replay isolado no HEAD do PR | **Verdes; não representam aplicação remota** |

O resultado verde da CI não altera esta conclusão: a fixture instala deliberadamente a RPC antiga, aplica as migrations corretivas e valida o estado esperado num ambiente isolado. O catálogo remoto continua a demonstrar que esse estado ainda não está instalado em produção.

### Implicação para a correção

A sequência corretiva deve preservar defesa em profundidade: remover a RPC legada; notificar apenas motoristas com licença e veículo administrativamente aprovados e documentação válida; exigir `verification_status = 'approved'` na RPC atual; instalar o trigger de atribuição para impedir bypass por outros caminhos de escrita; e testar chamadas diretas às duas assinaturas, estados pendentes/rejeitados, concorrência e reatribuição. A aplicação remota permanece bloqueada até à reconciliação do ledger, replay isolado e autorização explícita.


---

## Reconciliação semântica — primeiros candidatos financeiros (2026-12-13)

### SHA e gates desta passagem

- HEAD consultado: `66cfe508520b5448cc0a1ca68ea078e341042c14`.
- GitHub Actions `Driver freight notification SQL`, run `49074540109`: success.
- GitHub Actions `CI`, run `49074540132`: success.
- GitHub Actions `Supabase clean migration replay`, run `49074540113`: success.
- O comentário mais recente da Vercel indica deployment `Ignored`; não existe Preview validada para este HEAD.
- PR #130 permanece aberto, Draft e não merged. Nenhuma operação de produção foi executada.

### 1. `20261202120000_harden_p2p_payment_catalogue_and_reconciliation.sql`

- Candidato remoto pelo nome: `20261202123954 — harden_p2p_payment_catalogue_and_reconciliation`.
- As definições remotas consultadas de `payment_institution_type_for_channel`, `admin_create_payment_recipient`, `admin_update_payment_recipient`, `admin_update_payment_institution`, `admin_transition_marketplace_payout` e `admin_complete_p2p_order` correspondem funcionalmente às implementações esperadas no ficheiro local.
- O índice único de reconciliação por `(recipient_id, lower(btrim(bank_credit_reference)))` existe no catálogo. O nome físico remoto é `authorized_payment_reconciliations_recipient_bank_reference_uid`, diferente do sufixo `_uidx` usado no ficheiro local; a expressão e a unicidade observadas são equivalentes.
- `admin_complete_p2p_order(uuid,text)` lança `STRUCTURED_BANK_RECONCILIATION_REQUIRED`; EXECUTE não está disponível para `anon` nem `authenticated`.
- As RPCs administrativas consultadas têm `SECURITY DEFINER`, `search_path = ''`, EXECUTE para `authenticated` e não para `anon`; continuam dependentes de `assert_payment_admin()` para autorização funcional.
- Classificação: **equivalência funcional confirmada nos objetos consultados; hash/conteúdo histórico exato não demonstrável apenas pelo ledger**.

### 2. `20261202130000_disable_legacy_p2p_marketplace_checkout.sql`

- Candidato remoto: `20261202124339 — disable_legacy_p2p_marketplace_checkout`.
- A função `create_p2p_order(uuid,text)` continua no catálogo, mas EXECUTE está revogado para `PUBLIC`, `anon` e `authenticated`; apenas os papéis internos observados mantêm execução.
- Classificação: **efeito de segurança confirmado no catálogo**. A presença da função não significa que o checkout legado continue acessível.

### 3. `20261202170000_configurable_payment_recipient_workflow.sql`

- Candidato remoto: `20261202154842 — configurable_payment_recipient_workflow`.
- A tabela `payment_recipient_workflow_settings` existe com RLS ativo, sem policies, e acesso de tabela limitado aos papéis internos observados.
- As RPCs de leitura/alteração/verificação existem com `search_path = ''`; EXECUTE não está disponível para `anon`, e está disponível para `authenticated` com validação funcional por `assert_payment_admin()`.
- O trigger `trg_enforce_payment_recipient_workflow_checks` está instalado e executa `enforce_payment_recipient_workflow_checks()`.
- A expressão no ficheiro Git e na definição remota usa uma barra invertida (`\\s+`) e está correta no PostgreSQL com `standard_conforming_strings = on`.
- Teste read-only remoto com literais dollar-quoted: `\\s+` e `[[:space:]]+` normalizaram `AB 12` para `AB12`; o padrão com duas barras literais deixou o espaço intacto.
- **Correção da auditoria anterior:** a suspeita de defeito na regex foi um falso positivo causado pelo padrão de duas barras usado no teste inicial, não pelo código instalado. Retirar a classificação P1 e não criar migration para esta regex.
- O trigger mantém o advisory lock transacional e a comparação normalizada para duplicados. A validação de concorrência e cobertura de tabs continua recomendada como teste de robustez, mas não há evidência de falha funcional na implementação atual.

### Limites desta reconciliação

O ledger remoto guarda versão/nome, não o SQL histórico completo. Assim, a comparação acima confirma efeitos e definições atuais dos objetos consultados; não permite afirmar igualdade byte a byte entre o SQL aplicado originalmente e o ficheiro Git. Nenhum DDL/DML, migration repair, db push, deploy, merge ou alteração de dados foi executado.


---

## Auditoria KYC e custódia institucional — verificação adicional (2026-12-13)

### Objetos e controlos presentes

A inspeção read-only confirmou:

- `private.identity_verification_cases` e `private.identity_verification_events` existem; ambas têm RLS ativo e nenhuma policy de cliente.
- `public.legal_document_versions` e `public.legal_document_acceptances` existem e têm RLS ativo. A tabela de versões tem policy de leitura publicada; a tabela de aceitações não expõe policy de leitura direta.
- A função `record_identity_provider_result(...)` está limitada a `service_role`; não tem EXECUTE para `anon` nem `authenticated`.
- Os triggers `trg_guard_payout_beneficiary_kyc` e `trg_guard_p2p_beneficiary_kyc` estão instalados.
- O checkout e a listagem de destinatários incluem o modelo `authorized_representative` e verificam a existência de custódia institucional verificada antes de apresentar o destino como elegível.

### P1 — KYC histórico pode manter elegibilidade após reprovação mais recente

A função `get_my_identity_verification_status()` devolve o caso mais recente por `created_at DESC`. Porém, os triggers `private.guard_payout_beneficiary_kyc()` e `private.guard_p2p_beneficiary_kyc()` usam `EXISTS` sobre qualquer caso do utilizador com `status = 'verified'`, sem limitar ao caso mais recente.

A tabela `private.identity_verification_cases` permite vários casos por utilizador; a unicidade observada é por `(provider_key, provider_case_reference)`, não por `user_id`. Logo, o cenário `verified` histórico seguido de `rejected` ou `review_required` mais recente é possível.

Teste lógico read-only com duas linhas sintéticas (sem consultar dados pessoais): o estado mais recente foi `rejected`, enquanto o predicado `EXISTS(status='verified')` continuou verdadeiro. Assim, os triggers podem aceitar a aprovação/ativação do beneficiário com base numa verificação antiga, embora a interface apresente a verificação mais recente como reprovada ou pendente.

**Classificação: P1 — controlo de elegibilidade KYC para beneficiários P2P e payouts.**

Correção recomendada numa migration forward-only:
1. definir explicitamente a regra de validade: o caso mais recente por utilizador (e, se aplicável, por tipo de documento/provedor) deve estar `verified`;
2. bloquear quando o último caso estiver `pending`, `review_required`, `rejected` ou `expired`;
3. centralizar o predicado numa função privada reutilizável, ou repetir a mesma subconsulta determinística nos dois triggers;
4. acrescentar testes para histórico `verified → rejected`, `verified → review_required`, `verified → expired`, caso mais recente `verified`, e callbacks repetidos;
5. executar testes isolados de payout e P2P antes de qualquer proposta remota.

### Separação de funções — revisão complementar pendente

A RPC `admin_set_payment_recipient_active(uuid,boolean)` exige que o ativador seja diferente de `created_by` e `verified_by`, e que estes dois também sejam diferentes. A custódia tem ainda os campos próprios `custody_created_by` e `custody_verified_by`, com verificação de independência entre estes dois atores.

Fica pendente validar formalmente se a política de três atores deve abranger também os dois atores de custódia e o ativador. A função de ativação compara os campos gerais do destinatário, não compara diretamente `activated_by` com `custody_created_by` ou `custody_verified_by`. Não classificar isto como bypass confirmado sem fechar a regra de negócio, mas incluí-lo na revisão de separação de funções.

### Outros pontos de hardening

- `record_identity_provider_result(...)` verifica o papel através de `auth.role()`. O acesso está corretamente limitado a `service_role` no catálogo; a utilização de `auth.role()` deve ser revista numa passagem de modernização, sem alterar agora o controlo funcional.
- As tabelas KYC privadas mantêm RLS ativo e não apresentam policies de cliente; preservar este isolamento e nunca expor dados biométricos/documentais em views públicas ou logs.

Nenhum registo KYC real foi consultado. As consultas limitaram-se a definições, metadados, constraints, grants e um teste lógico com valores sintéticos. Nenhuma escrita foi executada.


---

## Correção de evidência e implementação da correção KYC — 2026-12-13

### Regex de identificadores — falso positivo retirado

A afirmação anterior de que a expressão estava defeituosa foi incorreta. O SQL de produção e a migration local contêm `\\s+` (uma barra invertida), que o PostgreSQL interpreta corretamente como classe de whitespace. O teste read-only corrigido confirmou `AB 12 → AB12`. Não é necessário alterar a migration de normalização; a classificação P1 foi retirada.

### KYC — problema confirmado e correção preparada

A definição remota dos dois triggers confirmou a falha:
- payout: filtra `status='verified'` antes de ordenar por `created_at DESC`; a consulta continua a encontrar um caso antigo `verified` mesmo quando existe um caso posterior `rejected`;
- P2P: usa `EXISTS(status='verified')` sem ordenar os casos.

Foi também identificado que o trigger de payout original só corria em `UPDATE OF status`, não em `INSERT`. A migration nova passa a proteger também a inserção de beneficiários de payout.

Ficheiros adicionados à branch:
- `supabase/migrations/20261213100000_enforce_latest_kyc_status_for_beneficiary_activation.sql`
- `supabase/tests/beneficiary_kyc_latest_case_fixture.sql`
- `supabase/tests/beneficiary_kyc_latest_case.test.sql`

A migration cria um helper privado determinístico (`created_at DESC, id DESC`), exige que o caso mais recente esteja `verified` nos dois triggers e passa a proteger também a inserção de beneficiários de payout. O teste cobre rejeição posterior, `review_required`, caso válido mais recente, empate temporal determinístico, inserção/atualização e grants do helper.

O workflow `.github/workflows/ci.yml` inclui agora uma base PostgreSQL isolada para executar fixture, migration e regressões. CI e clean replay estão em execução no HEAD mais recente; ainda não declarar a correção aprovada.

### Revogação e ciclo de vida — correção adicional preparada

A migration `20261213120000_revoke_beneficiary_access_on_kyc_regression.sql` fecha o cenário de beneficiário já ativo quando chega uma nova verificação não aprovada:

- Um advisory transaction lock por utilizador serializa callbacks KYC e operações de ativação/verificação.
- Um trigger `BEFORE` bloqueia a alteração do utilizador do caso KYC e obtém o lock; os guards de payout/P2P usam o mesmo lock.
- Um trigger `AFTER INSERT OR UPDATE OF status` consulta novamente o último caso. Se não estiver `verified`, suspende e coloca offline os beneficiários P2P, passa beneficiários payout verificados para `rejected`, limpa os campos de verificação e bloqueia payouts em `awaiting_manual_payout` ou `failed`.
- Payouts em `processing` não são alterados automaticamente. Os IDs ficam registados no evento KYC privado para revisão operacional.
- Um novo KYC válido não reativa automaticamente beneficiários: exige nova revisão administrativa.
- O teste verifica tanto INSERT como UPDATE de um caso KYC, revogação, auditoria, bloqueio de payouts pendentes e preservação de payouts em processamento.

Ficheiros:
- `supabase/migrations/20261213100000_enforce_latest_kyc_status_for_beneficiary_activation.sql`
- `supabase/migrations/20261213120000_revoke_beneficiary_access_on_kyc_regression.sql`
- `supabase/tests/beneficiary_kyc_latest_case_fixture.sql`
- `supabase/tests/beneficiary_kyc_latest_case.test.sql`
- `supabase/tests/beneficiary_kyc_revocation.test.sql`

### Reconciliação adicional — custódia institucional e documentos legais

As seis migrations seguintes têm correspondência exata de versão no ledger remoto:

| Migration local | Versão remota |
|---|---|
| `20261208233021_agrilink_institutional_custody_kyc_and_legal_terms_foundation.sql` | `20261208233021` |
| `20261208233323_agrilink_admin_custody_recipient_queue.sql` | `20261208233323` |
| `20261208233624_agrilink_enforce_institutional_custody_at_payment_intent.sql` | `20261208233624` |
| `20261209004657_align_marketplace_checkout_with_verified_custody.sql` | `20261209004657` |
| `20261209015247_agrilink_authorized_representative_custody.sql` | `20261209015247` |
| `20261209015356_agrilink_representative_custody_admin_projection.sql` | `20261209015356` |

Definições remotas consultadas: `admin_configure_payment_recipient_custody`, `admin_verify_payment_recipient_custody`, `admin_list_payment_recipient_custody`, `get_marketplace_payment_recipients`, `create_authorized_recipient_payment_intent` e `get_marketplace_checkout_summary`. As RPCs têm `SECURITY DEFINER`, `search_path = ''`, sem EXECUTE para `anon`, e acesso `authenticated` com validação funcional administrativa onde aplicável.

Controlos de dados:
- `payment_authorized_recipients`: RLS ativo, sem policies diretas; `anon` e `authenticated` sem privilégios de tabela. O acesso de aplicação passa por RPCs.
- `private.identity_verification_cases` e `private.identity_verification_events`: RLS ativo, sem policies de cliente; o schema `private` não concede USAGE a `anon` nem a `authenticated`.
- `legal_document_versions`: RLS ativo com leitura apenas de documentos publicados.
- `legal_document_acceptances`: RLS ativo, sem policy de leitura direta; privilégios de tabela limitados aos papéis internos observados.
- `record_identity_provider_result(...)`: EXECUTE limitado a `service_role`.

### P2 — consistência dos predicados de custódia

`get_marketplace_checkout_summary` exige explicitamente os atores de custódia não nulos e distintos, os dados legais e, para representante autorizado, o nome do principal. `get_marketplace_payment_recipients` e `create_authorized_recipient_payment_intent` usam um subconjunto dos predicados. As constraints da tabela e `admin_verify_payment_recipient_custody` também exigem dados legais e separação entre criador/verificador, pelo que não foi demonstrado bypass de utilizador: a tabela não aceita escrita direta de `authenticated`. Ainda assim, a diferença entre as três RPCs deve ser harmonizada numa migration futura e coberta por testes, para que listagem, resumo e criação de intent tenham exatamente o mesmo gate.

### Separação de funções — regra pendente de decisão

A ativação geral exige `created_by`, `verified_by` e `activated_by` distintos. A custódia exige `custody_created_by` diferente de `custody_verified_by`. A ativação não compara o seu ator com os dois atores específicos da custódia. A configuração atual garante independência dentro de cada fluxo, mas não define se os papéis dos dois fluxos devem ser globalmente distintos. Manter como decisão de política pendente, não como bypass comprovado.

### Validação do HEAD atual

- HEAD: `13166d4d4d5f43db708350ed6c8cc84f7c1f2a3b`.
- CI run `49077054733`: success.
- Supabase clean migration replay run `49077054768`: success.
- Marketplace SQL integration job: success, incluindo os testes de ativação e revogação KYC.
- PR event: CI run `49077060266` success; Driver freight notification SQL run `49077060312` success; replay PR run `49077060267` ainda a confirmar no momento desta atualização.
- Nenhuma migration foi aplicada ao Supabase remoto. Nenhum dado KYC real foi consultado ou alterado.


---

## Blockers operacionais de custódia e termos — snapshot read-only 2026-12-13

### Destinatários de pagamento

Consulta agregada de `public.payment_authorized_recipients` (sem expor nomes, números de conta ou dados pessoais):

| Indicador | Contagem |
|---|---:|
| Destinatários registados | 4 |
| Ativos | 2 |
| Verificados no fluxo geral | 2 |
| Custódia configurada | 3 |
| Custódia institucional verificada | 0 |
| Elegíveis para checkout institucional | 0 |

Também foi confirmado que não existem linhas com `custody_verified_at` preenchido. Assim, apesar de existirem destinatários ativos/verificados no fluxo geral, nenhum passa atualmente o gate de custódia usado pelo checkout. **P0 operacional:** o checkout de marketplace não tem neste snapshot um destino institucional elegível. Não é um defeito da RPC; falta concluir configuração e verificação independente da custódia do destinatário oficial/parceiro.

### Termos legais

A tabela `public.legal_document_versions` contém 1 versão, em estado `draft`; existem 0 versões `published` e 0 registos de aceitação em `public.legal_document_acceptances`.

**P1 operacional/legal:** a minuta criada pela migration não está publicada nem juridicamente aprovada e não há aceitação registada. Antes de ativar o fluxo contratual, a versão deve passar revisão jurídica, ter hash SHA-256 validado, ser publicada por processo autorizado e ser aceite pelos utilizadores aplicáveis. Não publicar automaticamente a minuta.

### Impacto no E2E

Mesmo com CI e clean replay verdes, o E2E financeiro de produção continua bloqueado por ausência de destinatário com custódia verificada e por ausência de termos legais publicados/aceites. Não realizar pagamento real nem declarar checkout pronto até estes gates serem resolvidos e testados.


---

## Hardening da separação de atores de custódia — 2026-12-13

A consulta read-only ao catálogo encontrou zero linhas com inconsistência entre `custody_verified_at`, `custody_created_by` e `custody_verified_by`. Foi preparada a migration forward-only:

- `supabase/migrations/20261213130000_enforce_custody_review_actor_separation.sql`
- `supabase/tests/custody_review_actor_separation.test.sql`

A constraint exige que:
- registo não verificado tenha `custody_verified_by IS NULL`;
- registo verificado tenha timestamp, criador e verificador não nulos;
- criador e verificador sejam atores distintos.

A constraint é criada `NOT VALID` e validada na mesma migration. O teste isolado passou, cobrindo registo válido, ausência de criador, mesmo ator e verificador sem timestamp.

### Gates no commit de código `17e8d01f2c2c1ce43333f6efad733672953bc644`

- CI push `49077541117`: success.
- Marketplace SQL integration: success, incluindo testes KYC e custódia.
- Clean migration replay push `49077541145`: success; reconstrução vazia e ledger final verificado.
- CI pull_request `49077544685`: success.
- Driver freight notification SQL pull_request `49077544673`: success.
- Clean replay pull_request `49077544680`: ainda em execução no momento desta atualização.

Nenhuma migration foi aplicada ao Supabase remoto. Os blockers operacionais continuam: zero destinatários com custódia verificada e nenhuma versão legal publicada/aceite.


---

## Reparação forward-only do dispatch de motoristas — 2026-12-13

O catálogo remoto ainda contém a RPC legada de 5 argumentos e não tem o trigger de aprovação de atribuição. Para evitar aplicar migrations antigas fora de ordem depois do ledger remoto de 12-12, foi criada uma migration de produção forward-only:

`supabase/migrations/20261213140000_enforce_approved_driver_dispatch_forward.sql`

A migration:
- revoga e remove `submit_freight_quote(uuid,text,numeric,numeric,integer)` se ainda existir;
- substitui `notify_verified_drivers_of_preorder_load()` para notificar apenas motoristas com email verificado, carta aprovada/válida e veículo ativo/aprovado, com capacidade, segurança, manutenção, inspeção e seguro válidos;
- cria `private.enforce_approved_driver_freight_assignment()` como guard de fronteira de base de dados;
- cria triggers separados para INSERT e UPDATE de atribuições. A separação foi feita após o teste isolado demonstrar que a forma combinada não bloqueava a autoatribuição no caminho INSERT;
- bloqueia veículo ausente, capacidade insuficiente e autoatribuição, além de licença/veículo não aprovados ou documentos expirados.

A RPC de 11 argumentos continua a ter internamente predicados menos estritos (`<> 'rejected'`), mas qualquer UPDATE que atribua driver/vehicle passa pelo trigger, que exige `approved`. O trigger passa a ser o gate autoritativo da atribuição.

### Testes e correções do pipeline

- Driver freight notification SQL run `49078453442`: success; aplica as duas migrations históricas e a migration forward-only, depois testa notificação, licença pendente, veículo pendente, seguro expirado, veículo ausente, capacidade insuficiente e autoatribuição.
- CI run `49078453425`: Marketplace SQL integration job success; build success.
- A primeira tentativa do teste driver falhou por um delimitador dollar-quote malformado no teste SQL; foi corrigido.
- Uma execução de CI seguinte falhou porque o job principal não aplicava a migration forward-only antes de testar a nova regra de autoatribuição. O workflow `.github/workflows/ci.yml` foi alinhado para aplicar a mesma migration antes do teste; a execução posterior passou.
- Clean migration replay run `49078453439`: ainda em execução no momento desta atualização.

### Estado de produção

A migration é apenas código na branch. A RPC legada e a ausência do guard continuam observadas no Supabase remoto até uma aplicação controlada e autorizada. Não executar `db push`, migration repair, DDL/DML, merge ou deploy sem autorização explícita e plano de rollback.


---

## Confirmação final dos gates de código — 2026-12-13

No commit de código `455c70ee3b575f0cf1b1756681230c70fe990479`:
- CI push run `49078449641`: success.
- Supabase clean migration replay push run `49078449628`: success, incluindo replay desde base vazia e verificação do ledger.
- CI pull_request run `49078453425`: success, build e Marketplace SQL integration.
- Driver freight notification SQL run `49078453442`: success.
- O replay duplicado do evento pull_request `49078453439` foi cancelado por concorrência; o replay push do mesmo commit concluiu com sucesso.

No HEAD documental atual `4d6603132ae4236057bf7c92e5ea309cec2a3779`, os workflows de documentação voltaram a correr: CI `49078650770` e clean replay `49078650793` em execução; Driver SQL `49078652349` success.

A validação verde do commit de código mantém-se. O estado remoto continua sem alterações: não houve aplicação das migrations nem deploy.


---

## Reconciliação adicional de migrations financeiras — 2026-12-13

### Equivalências confirmadas no catálogo remoto

As seguintes migrations foram comparadas com as funções, ACLs, colunas, constraints e índices efetivamente instalados:

| Migration local | Classificação | Evidência remota |
|---|---|---|
| `20261202120000_harden_p2p_payment_catalogue_and_reconciliation.sql` | Equivalente confirmado nos objetos críticos consultados | RPC legacy `admin_complete_p2p_order(uuid,text)` falha com `STRUCTURED_BANK_RECONCILIATION_REQUIRED`; funções administrativas de destinatários/payout existem como SECURITY DEFINER com search_path vazio e sem EXECUTE para anon; índice único de referência bancária por destinatário presente com nome histórico diferente. |
| `20261202170000_configurable_payment_recipient_workflow.sql` | Equivalente confirmado | Tabela settings existe com RLS, sem SELECT para anon/authenticated, acesso de leitura para service_role; defaults exigem revisão manual, referência e três intervenientes; RPCs administrativas presentes. |
| `20261209004657_align_marketplace_checkout_with_verified_custody.sql` | Superada por versões posteriores | Definição remota de checkout inclui `authorized_representative` e valida principal legal, refletindo as migrations seguintes. |
| `20261209015247_agrilink_authorized_representative_custody.sql` | Equivalência estrutural/funcional confirmada | Coluna `custody_principal_legal_name`, constraints dos três modelos e RPCs de configuração/verificação presentes. |
| `20261209015356_agrilink_representative_custody_admin_projection.sql` | Equivalência estrutural/funcional confirmada | RPC de projeção administrativa e funções de configuração/verificação presentes; ACL sem anon e com authenticated sujeito a autorização funcional. |

A equivalência é limitada aos objetos explicitamente inspecionados; não constitui prova de que cada byte de cada migration coincide com o SQL histórico aplicado.

### Divergência ausente confirmada: controlos de beneficiários P2P

A migration local `20261204100000_p2p_beneficiary_controls_and_audit.sql` não está representada no catálogo remoto. Foram confirmadas a ausência de:
- `public.p2p_beneficiary_controls`;
- `public.p2p_beneficiary_control_events`;
- RPCs `admin_list_p2p_beneficiaries`, `admin_set_p2p_beneficiary_control` e `admin_list_p2p_beneficiary_control_events`;
- trigger de bloqueio da reativação de beneficiários banidos;
- trigger append-only do histórico de controlos.

As tabelas base P2P e as colunas utilizadas pela migration existem. A lacuna é, portanto, específica ao módulo de controlo administrativo e respetivo histórico, e não uma ausência de toda a infraestrutura P2P.

Foi criada a migration forward-only `20261213150000_restore_p2p_beneficiary_controls_forward.sql`, que reintroduz os objetos sem reparar ou reescrever o ledger histórico. A migration também:
- rejeita `p_action IS NULL` e ações inválidas;
- mantém as tabelas privadas com RLS e sem grants diretos a anon/authenticated;
- impede UPDATE/DELETE e TRUNCATE no histórico append-only.

### Teste e validação

O teste `supabase/tests/finance_beneficiary_controls_and_confirmed_receipt.test.sql` valida a existência das tabelas e RPCs, privacidade/RLS, triggers append-only, bloqueio de reativação de banidos e recibos apenas após reconciliação bancária, com escopo do comprador e grants restritos.

No commit `f184b17d0da4d0125b6dadde36302a784c0d6e76`:
- CI run `49079078612`: success (build e Marketplace SQL integration).
- Clean migration replay run `49079078555`: replay desde base vazia, teste de beneficiários/recibos e verificação do ledger concluídos com success; limpeza da stack em curso no último polling.

Nenhuma migration foi aplicada ao Supabase remoto. A lacuna de produção permanece até aplicação controlada e autorizada.


### Auditoria adicional das RPCs de aceitação e proposta de frete — 2026-12-13

A inspeção das definições remotas identificou mais dois caminhos que dependem do guard de atribuição:
- `accept_freight_load(uuid,uuid,boolean)`: exige compromisso explícito, veículo ativo, documentos dentro da validade e condições de segurança, mas aceita carta/veículo com qualquer estado diferente de `rejected` e não valida `users.email_verified`.
- `submit_freight_quote(uuid,text,numeric,numeric,integer,uuid,double precision,double precision,double precision,double precision,boolean)`: verifica email, compromisso, carta/veículo e rota, mas também aceita estados diferentes de `rejected` em vez de exigir `approved`.
- `submit_freight_quote(uuid,text,numeric,numeric,integer)`: overload legado continua instalado e executável por `authenticated`; usa `users.load_capacity_kg` e não exige veículo registado/carta aprovada.

O trigger `private.enforce_approved_driver_freight_assignment()` da migration forward-only é necessário porque as duas RPCs mais recentes alteram `freight_loads.driver_id`, `vehicle_id` e `status` diretamente. O trigger valida no limite da base de dados a conta motorista verificada, carta explicitamente aprovada e válida, veículo ativo e explicitamente aprovado, capacidade, segurança, manutenção, inspeção e seguro. Assim, não depende de cada RPC implementar corretamente a mesma política.

Classificação: **P0 confirmado no catálogo remoto**. As definições consultadas provam permissividade nos caminhos instalados; não foi executada atribuição real nem alterado qualquer estado remoto. A correção continua apenas no PR até revisão e autorização de aplicação.


### Preservação do histórico de marketplace contra eliminação em cascata — 2026-12-13

A inspeção read-only das FKs e funções remotas confirmou um risco adicional:
- `admin_delete_product(uuid)` é `SECURITY DEFINER` e elimina explicitamente `orders` e `pre_orders` antes de eliminar o produto.
- `pre_orders.product_id` usa `ON DELETE CASCADE`; `freight_loads.pre_order_id` e os vínculos de `order_transaction_events` com pré-compra/encomenda/carga também usam cascatas.
- `freight_load_events`, `freight_load_locations`, `freight_load_location_history` e `freight_tracking_locations` usam cascata ao eliminar a carga.
- `prepare_pre_order_for_deletion()` bloqueava pré-compras aceites/concluídas e cargas em certos estados ativos, mas não protegia de forma geral o histórico de pré-compras canceladas/rejeitadas/expiradas.
- Existe fluxo administrativo de soft delete da pré-compra (`admin_remove_pre_order`) com `deleted_at`, `deleted_until`, `deleted_by` e `deletion_reason`, incluindo restauração limitada; o hard delete de produto não respeitava essa arquitetura.

O catálogo consultado continha 32 pré-compras, 23 cargas e 97 eventos de transação; não foi feita qualquer eliminação nem se conclui que o histórico já tenha sido perdido.

Foi preparada a migration forward-only `20261213160000_preserve_marketplace_history_on_delete.sql`, com guards de base de dados para produtos, pré-compras, encomendas e cargas, e uma versão endurecida de `admin_delete_product(uuid)` que recusa eliminar produtos com qualquer registo de marketplace antes de apagar likes/comentários. A remoção administrativa de pré-compras continua a ser soft delete; os registos sem histórico de marketplace continuam elegíveis para eliminação do produto.

O teste estrutural/ACL `supabase/tests/marketplace_history_delete_guards.test.sql` foi adicionado ao workflow de clean replay, depois do `supabase db reset`. A validação ainda depende do resultado do workflow no HEAD atual. Nenhuma migration foi aplicada ao Supabase remoto.


### Hard delete de utilizadores — preservação de evidência financeira e de auditoria — 2026-12-13

A leitura da RPC remota `admin_delete_user(uuid)` revelou que a função elimina explicitamente encomendas, pré-compras, produtos, comissões, transações/carteiras e `audit_logs` do utilizador antes de remover a conta. A função é `SECURITY DEFINER` e executável por `authenticated` (a autorização interna exige admin). A tabela `users` também tem política administrativa de DELETE e várias FKs em cascata.

Snapshot agregado read-only consultado: 2.270 registos em `audit_logs` e 14 carteiras de 14 utilizadores; `transactions`, `commissions`, `payment_intents`, `payment_allocations` e `payment_refunds` estavam vazios no snapshot. Não foram expostos IDs nem dados pessoais e nenhuma conta foi eliminada.

Foi preparada a migration forward-only `20261213170000_preserve_user_financial_history_on_delete.sql`:
- helper privado por ACL (`user_has_retained_marketplace_history`) que deteta histórico de auditoria, carteiras, pagamentos, comissões, pré-compras, encomendas, cargas, evidência de entrega, P2P, payouts, contratos futuros e pedidos de sourcing;
- trigger `BEFORE DELETE` em `users` para bloquear hard delete quando a identidade é referenciada por histórico retido;
- substituição de `admin_delete_user(uuid)` para executar o mesmo bloqueio antes de qualquer operação destrutiva, rejeitar autoeliminação e manter o hard delete apenas para contas sem histórico retido;
- mensagem de erro orienta para desativação/anonymização controlada, que continua a ser um fluxo separado a implementar/rever.

O teste estrutural/ACL `supabase/tests/user_history_delete_guards.test.sql` foi adicionado ao clean replay. O resultado de replay e a validação do novo HEAD ainda estão pendentes. Nenhuma alteração foi aplicada ao Supabase remoto.
