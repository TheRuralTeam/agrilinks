# Reconciliação técnica consolidada — AgriLink Web / PR #130

Data da reconciliação: 2026-12-13  
Repositório: `TheRuralTeam/agrilinks`  
Branch: `audit/marketplace-lifecycle-20261213`  
PR: [#130](https://github.com/TheRuralTeam/agrilinks/pull/130)  
HEAD de referência desta reconciliação: `ef6c748ab6ad9e5aa6b1fdf4f21400332239faad`

## 1. Finalidade e regra de evidência

Este documento consolida o estado técnico do PR e resolve a ambiguidade entre notas históricas, execuções de CI de commits anteriores e evidência do HEAD de referência.

Não existe garantia técnica séria de que “nada mais falhará”. O compromisso verificável é impedir que falhas conhecidas sejam ocultadas, que testes sejam enfraquecidos para obter sucesso, ou que um resultado antigo seja apresentado como prova do código actual. Cada gate deve ser associado ao SHA exacto, ao ambiente e ao resultado.

## 2. Estado do PR e da branch

- PR #130 está **open**, **Draft**, não merged e com base em `main`.
- HEAD de referência: `ef6c748ab6ad9e5aa6b1fdf4f21400332239faad`.
- O PR reporta 37 ficheiros alterados, 4.991 adições e 50 remoções na consulta efectuada.
- A branch contém trabalho de auditoria, migrations forward-only, testes SQL, workflows CI e documentação.
- Nenhuma migration desta branch foi aplicada ao Supabase remoto por este trabalho.
- Não houve alteração de dados financeiros/logísticos de produção, merge ou promoção de deployment.

## 3. Validação automatizada no SHA de referência

Todos os cinco workflows consultados para o SHA exacto `ef6c748ab6ad9e5aa6b1fdf4f21400332239faad` terminaram com sucesso:

| Evento | Workflow | Run | Resultado |
|---|---|---:|---|
| push | CI | 49086002736 | success |
| push | Supabase clean migration replay | 49086002650 | success |
| pull_request | CI | 49086006634 | success |
| pull_request | Supabase clean migration replay | 49086006636 | success |
| pull_request | Driver freight notification SQL | 49086006613 | success |

Jobs observados:
- CI: build e Marketplace SQL integration tests (fixtures PostgreSQL isoladas) concluídos com sucesso nos dois eventos.
- Clean replay: reconstrução da base Supabase local desde zero concluída com sucesso nos dois eventos.
- Driver freight notifications: verificação de elegibilidade/notificação concluída com sucesso.

Estes resultados substituem os estados “pending” ou “in progress” escritos nas notas de commits anteriores. Não substituem testes de browser, prova bancária real ou validação de produção.

## 4. Reconciliação das notas históricas

As notas anteriores no PR e nos documentos descrevem vários SHAs. Devem ser interpretadas assim:

1. Resultados associados a `cdf43cd`, `f184b17`, `b27cd0a`, `8d86e4a`, `57ed6cb`, `858de88` e outros commits são histórico de desenvolvimento e evidência desses commits; não são a fonte de verdade para o HEAD actual.
2. Quando uma nota antiga diz que um workflow estava pendente, cancelado ou em execução, o estado só é actualizado se houver uma execução posterior do mesmo gate no SHA de referência.
3. Um workflow cancelado durante o arranque da stack não é sucesso nem falha funcional; é uma execução inconclusiva e precisa de substituição completa.
4. A falha de TypeScript causada pela inferência estreita do identificador de amostra foi corrigida explicitamente com `sampleId: string = crypto.randomUUID()`; não foi removida a verificação strict.
5. O erro do teste SQL com delimitador dollar-quote truncado foi corrigido com delimitador nomeado; o workflow específico de notificação passou depois.
6. A regex SQL anteriormente suspeita foi reavaliada e classificada como falso positivo de teste; não foi criada alteração de produção para um defeito não demonstrado.
7. A falha Vercel `api-deployments-free-per-day` é uma limitação de quota, não uma falha de compilação da aplicação. Não se deve contornar a quota nem criar custos para obter um check verde.

## 5. Alterações técnicas consolidadas

### 5.1 Elegibilidade e atribuição de motoristas

- Corrigida a elegibilidade de carta e veículo para exigir estado explicitamente `approved`, em vez de aceitar qualquer estado diferente de `rejected`.
- Preparada migration forward-only para remover a RPC legada de cinco argumentos e reforçar a fronteira de atribuição no banco.
- O guard de atribuição valida identidade/email, carta aprovada e válida, veículo activo e aprovado, capacidade, segurança, manutenção, inspecção e seguro.
- Foram separados os triggers de INSERT e UPDATE após o teste isolado revelar que a forma anterior não protegia de forma fiável a inserção de atribuições.
- A notificação foi ampliada para cargas já disponíveis quando um motorista se torna elegível posteriormente; o caminho é serializado e evita notificações repetidas.
- Os testes cobrem estados pendentes/rejeitados, falta de veículo, capacidade insuficiente, seguro expirado e autoatribuição.

**Limite:** a migration correctiva continua no Git/PR. A auditoria read-only anterior encontrou a RPC antiga executável no Supabase remoto e o guard ausente. Não declarar o despacho de produção protegido antes da aplicação controlada e da verificação posterior do catálogo.

### 5.2 KYC e beneficiários

- A elegibilidade usa o caso KYC mais recente, ordenado por `created_at DESC, id DESC`.
- Casos recentes não verificados impedem aprovação/activação, mesmo que exista um caso histórico verificado.
- A regressão de KYC suspende beneficiários P2P, invalida a verificação de payout e exige nova revisão; não há reactivação automática.
- A alteração usa serialização transaccional para reduzir corridas entre alteração KYC e activação.
- A separação de actores de revisão de custódia foi reforçada e testada em fixtures isoladas.

**Limite:** testes isolados aprovados não significam que existam beneficiários reais elegíveis ou que a custódia institucional esteja configurada no ambiente remoto.

### 5.3 Controlos P2P e comprovativos

- Preparada migration forward-only para restaurar controlos e histórico de beneficiários ausentes no catálogo remoto.
- Acrescentadas verificações de RLS, privacidade, append-only, RPCs administrativas e reconciliação de comprovativos.
- O teste de recibo não pode ser interpretado como prova de crédito bancário.
- A reconciliação bancária independente continua distinta do comprovativo submetido pelo comprador.

### 5.4 Preservação de histórico

- Acrescentados guards e verificações estruturais para evitar eliminação de produto, pré-compra, encomenda, carga e utilizador quando existe histórico retido.
- As verificações actuais confirmam triggers, funções, ordem dos guards, RLS e privilégios.
- Os testes documentados são principalmente estruturais/ACL; não simulam ainda todas as tentativas de DELETE com dados sintéticos e verificação de invariância das linhas/contagens.

**Pendente:** testes runtime negativos por entidade, incluindo tentativa de DELETE e confirmação de rollback/ausência de perda de histórico.

### 5.5 GPS Web

- Introduzido histórico de posições com identificador idempotente por amostra.
- A RPC valida motorista atribuído, estado da carga, coordenadas e timestamp.
- Repetir a mesma amostra devolve o mesmo resultado; reutilizar o ID com payload diferente é rejeitado; amostra antiga não substitui a posição mais recente.
- A outbox passou de estado apenas em memória para persistência IndexedDB e sincronização ao retomar explicitamente a partilha.
- O workflow clean replay inclui contrato e testes runtime SQL da RPC.

**Pendente:** teste browser com IndexedDB real, refresh/fecho e reabertura, reconexão, quota, múltiplos separadores e visibilidade da contagem de amostras pendentes. Não certificar tracking offline integral antes disso.

### 5.6 UX e operações administrativas

A revisão estática identificou trabalho adicional necessário:
- distinguir falha de consulta de lista vazia no painel administrativo de cargas/liquidações;
- apresentar unidade de venda real em vez de assumir sempre kg;
- paginar listas administrativas que têm limite fixo;
- testar estados loading, empty, error, retry, upload e operações repetidas.

Estas observações são backlog de QA funcional; não são declaradas corrigidas sem commit e teste correspondentes.

## 6. Estado do catálogo remoto — evidência read-only anterior

A auditoria do catálogo remoto foi exclusivamente de leitura. O snapshot documentado identificou:
- 96 tabelas públicas;
- ledger remoto com 254 versões no momento da consulta;
- 270 ficheiros locais de migration no inventário então realizado;
- diferenças de timestamps/nomenclatura que impedem tratar uma comparação nominal como prova de equivalência;
- RPC legada de cinco argumentos ainda instalada e executável;
- ausência do guard/trigger de atribuição de motorista;
- ausência confirmada dos objectos específicos de controlo P2P repostos pela migration forward-only;
- zero destinatários com custódia institucional verificada e zero elegíveis para checkout no snapshot;
- uma versão de termos legais em draft, sem publicação nem aceitação no snapshot.

As contagens são snapshots, não invariantes. Não contêm dados bancários nem identificadores pessoais neste documento.

### Regra para reconciliação de migrations

- Correspondência de timestamp exacto, nome parecido ou objectos semelhantes não prova equivalência semântica.
- A classificação deve ser uma de: equivalente confirmado por conteúdo/definições/ACLs; superada por migration posterior; ausente confirmada; divergente; inconclusiva.
- Nunca executar `db push`, `migration repair`, reset ou DDL remoto para “alinhar” o ledger sem plano, backup restaurável, comparação de conteúdo e autorização.
- Não aplicar migrations em produção com base apenas na ordem dos ficheiros locais.

## 7. Preview Vercel e QA de browser

O PR contém um evento Vercel Bot que reporta uma Preview como **Ready**:
`https://agrilink-git-audit-marketplace-lifec-d1b2d6-agrilink-s-projects.vercel.app`

Isto é evidência de que foi criado um deployment Preview naquele momento; não prova que o deployment corresponda ao HEAD `ef6c748`, nem que os fluxos estejam funcionais. O PR também contém falhas de quota `api-deployments-free-per-day`. Antes de usar qualquer Preview como evidência:
1. confirmar o commit SHA exacto associado ao deployment;
2. confirmar que o deployment está Ready e acessível;
3. executar browser E2E autenticado por papel e guardar evidência;
4. testar viewports 320, 360, 390, 768, 1024, 1280 e 1440 px, teclado e acessibilidade.

Até essa confirmação, Preview E2E e revisão visual ficam **não certificados**.

## 8. Bloqueios funcionais e financeiros

- O checkout permanece bloqueado enquanto não existir beneficiário/custódia institucional elegível e verificado.
- Os termos legais precisam de revisão autorizada, publicação e aceitação pelo fluxo legítimo.
- A RPC/trigger de despacho precisa de aplicação controlada e validação remota posterior.
- O percurso comprador → fornecedor → motorista → entrega → reconciliação → três alocações precisa de E2E com perfis autenticados e dados sintéticos; produção exige evidência bancária real independente.
- O comprovativo do comprador nunca liberta fundos.
- Os estados comercial, financeiro e logístico permanecem independentes.
- Nenhuma certificação E2E de produção é concedida nesta reconciliação.

## 9. Plano de execução ordenado

1. Manter PR #130 Draft enquanto se fecha a validação de browser e os testes runtime pendentes.
2. Executar testes runtime de retenção de histórico e ampliar testes reais de IndexedDB.
3. Verificar a Preview contra o SHA exacto; se não corresponder, não a usar como evidência.
4. Completar revisão Web por papel, responsividade, acessibilidade e resiliência.
5. Concluir reconciliação semântica das migrations críticas restantes, com inventário de equivalência e divergências.
6. Preparar plano de aplicação forward-only, backup/restauro testado, pré-checks, pós-checks e plano de recuperação.
7. Solicitar autorização explícita antes de qualquer alteração remota, merge ou deployment.
8. Após eventual aplicação autorizada, consultar novamente o catálogo e executar smoke/E2E controlados; só então actualizar o estado de produção.

## 10. Matriz de estado

| Gate | Estado em 13-12-2026 | Evidência / condição para avançar |
|---|---|---|
| CI build/lint/TypeScript/tests | Aprovado no SHA de referência | Runs push e pull_request acima |
| Marketplace SQL integration | Aprovado no SHA de referência | Fixtures PostgreSQL isoladas |
| Clean replay desde zero | Aprovado no SHA de referência | Runs push e pull_request acima |
| Driver notification SQL | Aprovado no SHA de referência | Run pull_request acima |
| Migrations remotas | Não aplicado | Plano, autorização e reconciliação |
| Browser E2E autenticado | Pendente | Preview confirmada no SHA exacto |
| Revisão visual/acessibilidade | Pendente | Viewports e testes documentados |
| IndexedDB real/offline GPS | Pendente | Browser tests reais |
| DELETE runtime de histórico | Pendente | Fixtures e invariância após tentativa |
| Beneficiário/custódia checkout | Bloqueado no snapshot | Verificação institucional independente |
| Termos legais | Bloqueado no snapshot | Revisão, publicação e aceitação autorizadas |
| P2P/marketplace financeiro real | Não certificado | Crédito bancário independente e E2E |
| Produção / certificação E2E | Não certificado | Todos os gates funcionais, financeiros e logísticos |

## 11. Política para commits e alterações futuras

- Mensagens de commit claras, humanizadas e em Conventional Commits em português.
- Cada correcção deve incluir teste de regressão que falhe antes e passe depois, quando tecnicamente aplicável.
- Não alterar testes para esconder defeitos nem adicionar permissões excessivas para fazer fixtures passar.
- Não acumular commits enquanto um clean replay estiver a decorrer, salvo urgência; evitar cancelar execuções sem necessidade.
- Actualizar este documento e o resumo do PR sempre que um gate mudar de estado.
- Cada afirmação de aprovação deve indicar SHA, run, ambiente e escopo.


## 12. Validação posterior do HEAD — 2026-12-13

A reconciliação foi repetida no commit exacto `2a64e7b1302e133587613de62e297e400f498c1c`. Os cinco workflows associados a este SHA terminaram com `completed / success`, e todos os jobs observados também terminaram com sucesso.

| Evento | Workflow | Run | Resultado |
|---|---|---:|---|
| push | CI | 49116225424 | success |
| push | Supabase clean migration replay | 49116225388 | success |
| pull_request | Driver freight notification SQL | 49116230586 | success |
| pull_request | CI | 49116230628 | success |
| pull_request | Supabase clean migration replay | 49116230654 | success |

Escopo confirmado pelos jobs:
- CI: validação VAPID, auditoria npm, tipos das Edge Functions, testes de classificação de falhas push, validação multiagente, migration da fila em PostgreSQL isolado, lint, TypeScript, testes e build de produção com chave VAPID de teste.
- Marketplace SQL integration: elegibilidade/remoção da RPC legada, KYC, unificação de conversas, presença e limites de anexos cifrados, handover/recebimento e gates de alocação/libertação.
- Clean replay: stack Supabase local isolada, replay de todas as migrations desde base vazia, controlos P2P/recibos, guards de eliminação de histórico, contrato GPS, retries/autorização da RPC GPS e verificação do ledger.
- Driver freight notification SQL: teste isolado de notificação para motoristas elegíveis.

Esta execução substitui, para o SHA acima, qualquer estado anterior de workflows descrito como pendente ou em execução. Não transforma testes isolados em evidência de browser E2E, IndexedDB real, integração bancária, compatibilidade do catálogo remoto ou produção.

### Estado de acesso à Preview Vercel

O comentário do Vercel Bot identifica uma Preview Ready associada ao deployment `EzM7UQvpNG8Hy9KYezLpawktYi3A`, mas a consulta autenticada aos metadados do deployment foi recusada por falta de autorização ao scope da equipa `agrilink-s-projects`. Portanto, o SHA desse deployment ainda não foi confirmado e a URL não pode ser aceite como Preview validada para este commit. É necessária autorização do utilizador à equipa Vercel para consultar o `gitSource` e confirmar o SHA.

### Estado e próximos gates

- PR #130 permanece aberto, Draft e não merged.
- Nenhuma migration foi aplicada ao Supabase remoto; não houve DDL/DML de produção, operação financeira ou alteração logística.
- CI, integração SQL isolada, clean replay e teste SQL de notificações estão aprovados no SHA `2a64e7b1302e133587613de62e297e400f498c1c`.
- Browser E2E, revisão visual/acessibilidade, IndexedDB real, testes runtime negativos de DELETE, reconciliação semântica restante e validação remota continuam pendentes.
- Beneficiário/custódia institucional e termos legais permanecem bloqueios para o percurso financeiro real, conforme o snapshot read-only anterior.
- Não avançar para merge, deployment manual ou aplicação remota sem os gates restantes e autorização explícita.

