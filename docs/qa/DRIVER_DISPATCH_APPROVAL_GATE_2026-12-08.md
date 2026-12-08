# AgriLink — aprovação de motorista antes do despacho

**Data:** 2026-12-08  
**PR:** [#108 — fix(freight): restore driver dispatch visibility and alerts](https://github.com/TheRuralTeam/agrilinks/pull/108)  
**Branch:** `fix/driver-freight-dispatch-visibility-20261206`

## Contexto e risco

O fluxo anterior tratava `verification_status <> 'rejected'` como condição suficiente. Isso incluía registos `pending_review`, permitindo notificar ou tentar atribuir cargas a motoristas cujo documento/veículo ainda não tinha sido aprovado.

Os estados são distintos e não intercambiáveis:

- `pending_review`: submetido, aguarda validação administrativa;
- `approved`: validado e elegível, desde que os documentos continuem válidos;
- `rejected`: não elegível.

## Alterações nesta branch

### 1. Migration forward

Ficheiro: `supabase/migrations/20261208130000_require_approved_driver_dispatch.sql`

- Cria um trigger de fronteira de dados em `public.freight_loads`, executado quando uma nova atribuição ou aceitação é efectuada.
- Exige motorista registado, email verificado e licença aprovada, emitida e válida.
- Exige veículo pertencente ao motorista, activo e aprovado.
- Verifica capacidade, travões, pneus, luzes, condição da carroçaria, manutenção, inspecção e seguro.
- Rejeita a atribuição antes de persistir quando qualquer condição falha.
- Actualiza a função de notificações para usar exactamente o estado `approved`, em vez de apenas excluir `rejected`.
- Não altera migrations anteriores: a correcção é forward-only.

O trigger protege as RPCs actuais e futuros caminhos de escrita que tentem atribuir um motorista, sem depender exclusivamente da validação da interface.

### 2. Interface Web

Ficheiro: `src/pages/ProximasCargas.tsx`

- A carta só é considerada pronta com `verification_status = 'approved'` e datas válidas.
- Um veículo só é elegível se estiver activo, aprovado, em condições de segurança e com documentos válidos.
- Veículos pendentes ficam visíveis para consulta, mas não podem ser seleccionados para despacho.
- Um veículo novo submetido para revisão não provoca aceitação imediata; a interface informa que deve aguardar aprovação administrativa.
- As acções de aceitar e propor preço são bloqueadas no cliente quando a licença não está aprovada. A garantia definitiva permanece no banco de dados.

### 3. Testes isolados

Ficheiros:
- `supabase/tests/driver_load_notifications_fixture.sql`
- `supabase/tests/driver_load_notifications.test.sql`
- `.github/workflows/driver-freight-notification-sql.yml`

Cenários cobertos:
- motorista com licença aprovada + veículo aprovado + documentos válidos: recebe notificação e pode ser atribuído;
- licença pendente: não recebe notificação e não pode ser atribuído;
- veículo pendente: não recebe notificação e não pode ser atribuído;
- seguro expirado: não recebe notificação e não pode ser atribuído;
- veículo aprovado com capacidade suficiente: caminho positivo.

O workflow aplica a migration de notificação e a nova migration forward num PostgreSQL efémero, antes de executar os testes. Não usa dados nem credenciais de produção.

## Validação e limites

- A validação SQL dedicada passou no commit `650ba7520a69de051ba81f4d92840e09ff46f726` (run #48061989814). A CI geral também passou nesse commit (run #48061728730). O merge commit que integrou `main` desencadeou uma nova ronda de validações; o head final continua sujeito a esses resultados.
- O replay integral de migrations tem de passar no mesmo commit final.
- A branch foi reconciliada com a `main` por um merge commit explícito (`a24d11cf7d69e3b53d71a0a59a3b1be482b21beb`). A comparação após a reconciliação confirmou `behind_by = 0`, `ahead_by = 18` e ausência de conflitos de ficheiros com os commits da `main`.
- O teste isolado cobre a função de trigger e notificações, mas não substitui o E2E autenticado de motorista, fornecedor e comprador.
- Não aplicar esta migration ao Supabase de produção até concluir revisão do diff, confirmar o ledger/schema e estabelecer rollback seguro.
- Não foram alterados pagamentos, allocations, beneficiários ou saldos.

## Critério de conclusão

A PR só deve sair de draft depois de todos os workflows do head final estarem verdes, da branch estar actualizada com `main`, e da revisão confirmar que os estados de aprovação são consistentes em UI, notificações e atribuição no banco de dados.
