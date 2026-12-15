# AgriLink — plano de encerramento técnico e entrada segura em produção

**Data de referência:** 15-12-2026 (Africa/Luanda)  
**Repositório:** `TheRuralTeam/agrilinks`  
**Branch-base consultada:** `main` — `51e3bf9b20531e8d728832eb32d793243613a051`  
**Projecto Supabase:** `oqcrfqtlfqwrxxmsjpaf` (região São Paulo / `sa-east-1`)  
**Objectivo:** fechar os bloqueios de backup, reconciliação, integridade do Marketplace e validação operacional sem gerar deploys ou alterações remotas desnecessárias.

> Este documento é um plano de execução e um registo do estado conhecido. Não é uma declaração de que a produção foi corrigida. Um ficheiro SQL no Git, um PR aberto, um clean replay verde ou um Preview Ready não provam que a migration esteja aplicada no Supabase nem que uma venda real esteja operacional.

## 1. Resumo executivo

O encerramento deve ser conduzido como um único processo controlado, não como uma sequência indefinida de PRs e deploys.

| Frente | Estado em 15-12-2026 | Evidência / condição para fechar |
|---|---|---|
| Backup gerido Supabase | Disponibilidade reportada no painel; snapshot actual por confirmar | Registar data/hora, estado, retenção e procedimento de recuperação |
| Backup lógico | Preparação documentada em PR #132; execução real não comprovada | Dump real de roles/schema/data, checksums e cópia privada off-site |
| Restauro | Não comprovado | Restore drill em PostgreSQL 17 isolado e validação de invariantes |
| Reconciliação estrutural | Parcial / não certificada | Comparação semântica entre ledger remoto, migrations Git e catálogo real |
| Reconciliação Marketplace histórica | Pendente | Inventário e decisão por registo, sem alterar as pré-compras automaticamente |
| Contrato de pré-compra | Alteração proposta no PR #131 | Merge/aplicação só depois de gates; confirmar comportamento no remoto |
| Reserva de stock pós-crédito bancário | Alteração proposta no PR #132 | CI no SHA final, revisão, aplicação controlada e testes de concorrência |
| Pagamentos centrais | Checkout continua bloqueado até existir destino institucional elegível | Conta/custódia verificada, crédito reconciliado e alocações/payouts comprovados |
| Frontend/backend E2E | Não certificado | Testes autenticados por papel no ambiente publicado |
| Publicação Vercel | Não é o próximo passo | Evitar novo deployment até a branch aprovada e os gates de backend estarem fechados |

### Decisão operacional

1. Congelar deploys e alterações de produção enquanto se prepara e valida a recuperação.
2. Fechar backup e restauro antes de qualquer DDL/DML remoto.
3. Reconciliar o catálogo real e o ledger de migrations antes de escolher a sequência SQL.
4. Fechar o contrato comercial, stock e financeiro em ambiente isolado.
5. Aplicar migrations em lotes pequenos, autorizados e verificáveis.
6. Só depois validar a experiência Web de ponta a ponta e decidir uma única publicação controlada.

## 2. Estado GitHub conhecido

Consulta efectuada ao GitHub em 15-12-2026:

- PR [#131 — contrato de pré-compra](https://github.com/TheRuralTeam/agrilinks/pull/131): aberto, Draft, não merged. O seu HEAD tinha CI, clean replay e testes SQL concluídos com sucesso na consulta anterior.
- PR [#132 — reserva de stock após confirmação bancária independente](https://github.com/TheRuralTeam/agrilinks/pull/132): aberto, Draft, não merged. O HEAD consultado era `b948970d4f0974020e9bfa76e29423fba6b356ea`; CI, clean migration replay e Driver freight notification SQL estavam em execução na consulta.
- PR #132 inclui documentação de auditoria do catálogo, reconciliação técnica, backup/restauro e hardening, bem como o script de backup lógico. Esses ficheiros pertencem à branch do PR e não devem ser tratados como integrados em `main` enquanto o PR não for merged.
- O comentário automático da Vercel no PR #132 indicou um deployment ignorado. Não é um deployment de produção e não justifica iniciar outro.

**Regra:** voltar a consultar os PRs e os workflows antes de qualquer decisão. Os resultados têm de corresponder ao SHA exacto que será integrado; checks de commits anteriores não certificam o HEAD actual.

## 3. Invariantes de negócio e segurança

As seguintes regras são gates obrigatórios:

### 3.1 Três dimensões independentes

- **Comercial:** pré-compra, aceitação, rejeição, cancelamento e conclusão da encomenda.
- **Financeira:** intenção, declaração do comprador, crédito bancário confirmado, reconciliação, alocação, retenção e payout.
- **Logística:** atribuição, recolha/handover, trânsito, evidência de entrega e recepção.

Uma transição numa dimensão não deve falsificar ou avançar automaticamente outra dimensão sem a condição explícita correspondente.

### 3.2 Pré-compra e stock

- A pré-compra não reserva stock.
- A pré-compra não decrementa `products.quantity` nem incrementa `reserved_quantity`.
- Não criar expiração temporizada que sugira uma reserva inexistente.
- A reserva ocorre apenas depois de confirmação independente do crédito bancário e validação atómica do stock.
- Se o crédito estiver confirmado mas o stock estiver indisponível/divergente, registar a reconciliação bancária, bloquear o fluxo com código auditável e não criar allocations nem marcar a compra como paga.
- A conclusão consome a reserva real; cancelamento/rejeição liberta apenas reservas efectivamente existentes.
- Não corrigir automaticamente dados históricos sem inventário, decisão e registo de auditoria.

### 3.3 Pagamento e custódia

- O comprador paga para um destino central AgriLink ou parceiro institucional formalmente autorizado.
- O comprovativo ou referência declarado pelo comprador é evidência auxiliar; não confirma crédito.
- A confirmação de crédito exige consulta independente ao banco/extracto e um actor com permissão financeira.
- O actor que cria/configura um beneficiário não pode ser o único actor que verifica/activa a mesma conta.
- Alterações a titular, instituição ou identificador bancário invalidam a verificação anterior.
- Não activar destinos pessoais ou não verificados como se fossem contas institucionais.
- Sem integração bancária/PSP comprovada, descrever o fluxo como transferência manual com reconciliação humana; não afirmar pagamento automático.

### 3.4 Alocações e libertação

Após confirmação bancária válida, o sistema deve gerar exactamente as parcelas previstas no snapshot financeiro imutável:
1. fornecedor;
2. motorista;
3. comissão/plataforma.

As parcelas permanecem bloqueadas até os requisitos de entrega e recepção serem cumpridos. A libertação exige reconciliação independente, evidência logística e operação administrativa autorizada, com idempotência e auditoria. Não libertar com base apenas no estado comercial ou no comprovativo do comprador.

## 4. Fase A — backup e recuperação

Executar o procedimento detalhado em [Backup, restauro e reconciliação estrutural](BACKUP_RESTORE_AND_SCHEMA_RECONCILIATION_2026-12-15.md).

Critérios de saída:
- backup gerido recente verificado no painel;
- dump lógico real completo;
- checksums validados;
- cópia privada separada e protegida;
- Storage exportado separadamente;
- restore drill PostgreSQL 17 aprovado;
- contagens/invariantes e permissões verificadas;
- RPO/RTO medidos e registados.

Se qualquer item falhar, parar. Não avançar para migrations remotas.

## 5. Fase B — reconciliação estrutural

A reconciliação deve comparar três fontes distintas:

1. **Ledger remoto:** migrations efectivamente registadas no Supabase.
2. **Git:** ficheiros SQL versionados, conteúdo e histórico de commits.
3. **Catálogo PostgreSQL:** tabelas, colunas, constraints, índices, funções, triggers, policies RLS, grants e configurações relevantes.

Não basta comparar nomes ou timestamps. Para cada migration, classificar:
- aplicada e semanticamente equivalente;
- aplicada com conteúdo divergente;
- registada no ledger mas objectos ausentes;
- objectos presentes sem migration correspondente;
- migration local ausente do ledger;
- equivalência histórica comprovada por conteúdo;
- divergência por resolver.

A auditoria read-only de 13-12-2026 documentou divergências de timestamps no ledger e FKs de histórico com `ON DELETE CASCADE`. Também identificou uma RPC legada de submissão de proposta de frete ainda executável no catálogo observado. Confirmar novamente estes pontos antes de agir: o catálogo pode ter mudado desde o snapshot.

**Proibido:** `db push`, `migration repair`, reset ou aplicação de migrations com base apenas em nomes semelhantes ou numa lista de ficheiros.

Critérios de saída:
- inventário por migration com decisão e evidência;
- diff semântico por objecto;
- lista de riscos P0/P1/P2;
- plano forward-only;
- clean replay desde zero no SHA final;
- testes de regressão e concorrência aprovados.

## 6. Fase C — reconciliação Marketplace histórica

A auditoria de catálogo de 13-12 registou 32 pré-compras no snapshot. A descrição do PR #132 refere 33 pré-compras históricas a preservar. Estes números pertencem a momentos/fontes diferentes e não devem ser tratados como contagem actual reconciliada.

Procedimento:
1. Fazer nova contagem read-only por estado e data.
2. Exportar identificadores internos para uma folha de trabalho privada, nunca para documentação pública.
3. Comparar `pre_orders.stock_reserved`, quantidade do produto, quantidade reservada e histórico de eventos.
4. Identificar reservas sem pré-compra, pré-compras marcadas como reservadas sem efeito real, quantidades negativas e produtos removidos/inactivos.
5. Para cada discrepância, registar valor actual, valor esperado, origem provável, impacto, decisão e aprovador.
6. Corrigir apenas com script transaccional revisto, backup aprovado, dry-run, contagem antes/depois e rollback operacional.
7. Preservar o histórico de eventos; não apagar nem recriar pedidos para “limpar” contagens.

A reconciliação histórica é separada da nova regra de reserva pós-crédito. A migration nova não corrige automaticamente as pré-compras antigas.

## 7. Fase D — validação financeira e logística

Executar a matriz de aceitação em [Marketplace — matriz de testes financeiros e E2E](../qa/MARKETPLACE_FINANCIAL_E2E_ACCEPTANCE_2026-12-15.md).

O fluxo só passa se:
- conta institucional elegível e custódia validada;
- intenção ligada à pré-compra e com referência idempotente;
- comprovativo do comprador não altera o estado de crédito;
- confirmação bancária independente é registada por actor autorizado;
- stock é verificado e reservado atomicamente;
- exactamente três allocations são criadas, sem duplicação;
- indisponibilidade de stock não cria allocations nem pagamento concluído;
- entrega é comprovada e recepção confirmada;
- libertação é idempotente e auditada;
- pagamentos de saída são comprovados separadamente.

Não realizar pagamentos reais de teste sem autorização financeira e sem beneficiários/destinos aprovados. Usar fixtures e contas sandbox em QA.

## 8. Fase E — aplicação controlada no Supabase

Pré-condições cumulativas:
- Fases A–D aprovadas no ambiente isolado;
- PR e SHA finais revistos;
- migrations forward-only ordenadas e semanticamente reconciliadas;
- plano de execução e recuperação aprovado;
- janela e responsável autorizados;
- backup gerido e lógico confirmados no próprio dia.

Execução:
1. Capturar estado pré-aplicação (ledger, catálogo e invariantes).
2. Aplicar apenas o primeiro lote aprovado.
3. Consultar o ledger e o catálogo imediatamente.
4. Executar testes pós-migration e verificar grants/RLS/triggers.
5. Comparar invariantes e logs.
6. Prosseguir para o lote seguinte apenas com aprovação explícita.
7. Registar comando/ferramenta, timestamp, actor, versão, SHA e resultados sem incluir segredos.

Não executar alterações remotas por este plano automaticamente. A aplicação requer autorização específica no momento da execução.

## 9. Fase F — validação Web e publicação

Antes de qualquer deployment:
- build, TypeScript estrito, lint e testes da aplicação aprovados no SHA final;
- clean migration replay e testes SQL aprovados;
- Preview corresponde ao SHA final e é acessível;
- testes Web por papel concluídos;
- erros de consola/rede e regressões críticos resolvidos;
- backend remoto já reconciliado e validado.

Smoke tests mínimos:
- login/logout e autorização por papel;
- comprador cria pré-compra e consulta histórico;
- fornecedor recebe e responde;
- motorista elegível recebe/aceita carga;
- Admin revê entrega e evidências;
- área financeira mostra estado verdadeiro, sem dados bancários expostos;
- permissões RLS impedem acesso cruzado;
- notificações e chat não duplicam operações.

**Vercel:** não criar projectos alternativos nem disparar deployments repetidos. Confirmar o projecto correcto, Production Branch `main`, regra Ignored Build Step e Build Logs. Fazer uma única publicação autorizada depois de todos os gates. Registar deployment ID, URL, SHA, estado final e smoke tests.

## 10. Registo de decisão e evidência

Manter um registo por execução:

| Campo | Registo obrigatório |
|---|---|
| Data/hora | UTC e Africa/Luanda |
| Responsável | Actor autenticado |
| Ambiente | local isolado / preview / produção |
| Commit SHA | SHA integral |
| Migration / lote | IDs e ordem exacta |
| Backup | identificador, timestamp, checksums |
| Antes/depois | contagens e invariantes |
| Testes | nome, comando, resultado |
| Logs | links ou localização privada |
| Decisão | aprovado / rejeitado / bloqueado |
| Recuperação | acção e resultado, se aplicável |

## 11. Definição de concluído

O AgriLink só pode ser declarado pronto para produção quando:
- recuperação é demonstrável;
- estrutura remota é semanticamente reconciliada;
- histórico Marketplace está reconciliado ou as discrepâncias estão formalmente isoladas e sem risco para o fluxo novo;
- migrations foram aplicadas e verificadas;
- destino de cobrança institucional está elegível;
- uma venda de QA percorre todo o ciclo;
- nenhuma parcela é libertada sem gates financeiros e logísticos;
- frontend e backend passam E2E por perfil;
- a versão publicada corresponde ao SHA aprovado;
- existe evidência reproduzível para cada afirmação.

Não existe promessa de “nunca falhar”. O objectivo é falhar de forma segura, detectar regressões, impedir duplicações e conseguir recuperar.

## 12. Referências de implementação

- [PR #131 — contrato de pré-compra](https://github.com/TheRuralTeam/agrilinks/pull/131)
- [PR #132 — reserva de stock após crédito bancário](https://github.com/TheRuralTeam/agrilinks/pull/132)
- [Estado do checkout centralizado — 09-12-2026](P2P_CENTRALIZED_CHECKOUT_PRODUCTION_STATUS_2026-12-09.md)
- [Handover financeiro P0](FINANCE_P0_HANDOVER_2026-11-30.md)
- [Reconciliação P2P](P2P_PRODUCTION_RECONCILIATION_HANDOFF_2026-12-02.md)
- [Auditoria do ciclo Marketplace](../architecture/MARKETPLACE_LIFECYCLE_PRODUCTION_CATALOG_AUDIT_2026-12-13.md) — documento presente na branch do PR #132 à data desta documentação; confirmar integração antes de usar o caminho em `main`.


## Adenda de consolidação — 15-12-2026

Este documento foi incorporado na branch `release/production-consolidation-20261215` como referência operacional. As referências a PRs, SHAs, estados e contagens no corpo principal são snapshots históricos da data indicada; prevalecem os estados actuais registados em `docs/release/PRODUCTION_CONSOLIDATION_SINGLE_RELEASE_2026-12-15.md` e os resultados dos workflows associados ao SHA final. A incorporação documental não executa backup, restore, migration, alteração de dados, nem validação E2E.
