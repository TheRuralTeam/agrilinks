# Handoff — ciclo de compra/venda P2P e reconciliação

**Data:** 02-12-2026
**Branch:** `feat/admin-bank-catalogue-agrilink-accounts`
**Estado:** validação isolada concluída para o conjunto financeiro/P2P; reconciliação do ledger e prontidão de produção bloqueadas.

## Resumo executivo

Esta branch contém a implementação do catálogo de destinatários de pagamento, controlos financeiros administrativos e etapas adicionais do fluxo P2P: origem dos fundos, validação do destino, comprovativo do comprador, confirmação do beneficiário, fila de reconciliação administrativa e nomeação/consentimento de beneficiários.

O fluxo **não está activo em produção**. A leitura read-only do Supabase de produção confirmou que:

- `public.p2p_orders` e `get_my_p2p_operations()` existem; a versão remota do RPC ainda devolve 13 colunas;
- `public.p2p_manual_bank_configuration`, `public.p2p_fund_traces` e `public.is_p2p_manual_bank_enabled()` não existem;
- `authenticated` não tem `EXECUTE` em `public.create_p2p_order(uuid,text)`;
- as colunas de comprovativo do comprador e confirmação do beneficiário da migration local `20261202140600` não existem no schema remoto.

Não houve `db push`, `migration repair`, escrita de dados, transferência bancária, alteração de configuração ou deployment nesta validação. Não declarar o fluxo funcional em produção nem abrir o gate manual.

## Alterações e ficheiros-chave

- [AdminBankAccounts.tsx](../../src/pages/AdminBankAccounts.tsx), [AdminFinanceControl.tsx](../../src/pages/AdminFinanceControl.tsx), [AdminPaymentOperations.tsx](../../src/pages/AdminPaymentOperations.tsx) e [AdminDashboard.tsx](../../src/pages/AdminDashboard.tsx): catálogo e áreas de administração financeira.
- [p2pService.ts](../../src/features/p2p/p2pService.ts), [P2PBeneficiary.tsx](../../src/pages/P2PBeneficiary.tsx), [MyPurchases.tsx](../../src/pages/MyPurchases.tsx) e [marketplaceCheckoutService.ts](../../src/features/marketplace/marketplaceCheckoutService.ts): fluxo de beneficiários, checkout e operações.
- [20261008073000_harden_pre_order_response_lifecycle.sql](../../supabase/migrations/20261008073000_harden_pre_order_response_lifecycle.sql): corrigidos três delimitadores PL/pgSQL inválidos (`$` isolado para `$$`).
- [20261202140600_p2p_payment_proof_and_beneficiary_receipt.sql](../../supabase/migrations/20261202140600_p2p_payment_proof_and_beneficiary_receipt.sql): corrigido o conflito de tipo de retorno do RPC com `DROP FUNCTION` sem `CASCADE`, seguido da criação da nova assinatura e reposição dos privilégios.
- [20261202141800_admin_p2p_reconciliation_queue.sql](../../supabase/migrations/20261202141800_admin_p2p_reconciliation_queue.sql) e [20261202143100_admin_p2p_beneficiary_nominations.sql](../../supabase/migrations/20261202143100_admin_p2p_beneficiary_nominations.sql): gates de reconciliação e convites/consentimento.
- [RELEASE_QA_CHECKLIST.md](../qa/RELEASE_QA_CHECKLIST.md): registo de QA, evidências e decisão actual.
- [p2p-kyc-aml-policy-draft.md](../compliance/p2p-kyc-aml-policy-draft.md): rascunho de política de compliance; requer revisão humana/legal antes de aprovação.

`src/main.tsx` foi inspeccionado porque estava associado ao pedido, mas não foi alterado.

## QA executado

- Restaurado um dump **somente de schema** de produção num PostgreSQL isolado, sem dados de utilizadores.
- 11 migrations financeiras/P2P locais foram aplicadas sequencialmente sobre esse snapshot. O replay inicialmente encontrou o conflito de retorno de `get_my_p2p_operations()`; depois da correcção, as migrations finais também passaram.
- Cinco testes SQL passaram: comprovativo/recibo P2P, nomeação de beneficiários, correspondência do destino, gate manual fechado e controlos financeiros.
- Verificado no clone: a nova função devolve 17 colunas, `authenticated` tem execução, `anon` não tem, e `enabled` permanece `false`.
- Verificados na produção, em modo read-only: assinatura antiga de 13 colunas, ausência de dependências SQL da função antes do `DROP` controlado, gate/configuração ausentes e checkout legado sem execução para `authenticated`.
- Validações anteriores desta branch: 30 ficheiros Vitest / 133 testes, TypeScript estrito e build passaram; ESLint sem erros e com um aviso preexistente em `src/pages/AdminDashboard.tsx:416`. `git diff --check` passou.

O replay não é um replay vazio de todo o histórico: é um conjunto de migrations locais financeiras/P2P sobre um snapshot do schema actual. Os testes SQL cobrem asserções de estrutura e lógica seleccionada, não uma transferência real nem E2E com perfis de produção.

## Reconciliação do ledger — bloqueios

Leitura read-only mais recente:

- 235 migrations remotas, da versão `20251022110852` até `20261202161442`;
- 228 migrations locais;
- 73 IDs coincidentes: 69 lexicalmente equivalentes e 4 com conteúdo divergente;
- 87 correspondências lexicais candidatas entre IDs diferentes.

As quatro divergências de mesmo ID:

1. `20261009120808`: o ficheiro local inclui criação de segredo Vault e alteração do cron; o remoto não inclui esses blocos.
2. `20261101010028`: o ficheiro local inclui um `COMMIT` extra.
3. `20261125082808`: diferenças extensas no workflow administrativo de destinatários.
4. `20261125085228`: o SQL remoto contém funções adicionais.

As 87 correspondências entre timestamps diferentes ainda não foram mapeadas e confirmadas uma a uma. Não renomear migrations nem executar `migration repair` com base apenas em semelhança lexical. Os SQLs recuperados e o dump isolado eram artefactos temporários e foram removidos; recuperar novamente read-only, se necessário.

## Próximas etapas para quem continuar

1. Recuperar novamente o ledger remoto em modo read-only e produzir um mapa verificável das 87 correspondências entre versões, preservando todos os SQLs remotos.
2. Rever cada uma das quatro divergências com contexto de dependências, efeitos já presentes no schema e ordem histórica. Em particular, não aplicar a versão local `20261009120808` sem resolver explicitamente a diferença Vault/cron.
3. Rever o backfill `user_consent_at = created_at` em `20261202143100` contra a origem real dos registos de candidatura em produção. O clone não continha dados de utilizadores; não foi possível validar essa premissa.
4. Comparar a migration `20261202140600` e as duas seguintes com as migrations remotas posteriores `20261202154842` e `20261202161442`, procurando substituições funcionais e incompatibilidades de ordem, além das assinaturas SQL.
5. Repetir o replay no clone limpo depois de fechar o mapa e as decisões; executar os testes SQL relevantes e testes de autorização/RLS com dados sintéticos e perfis distintos.
6. Só depois de revisão/aceitação explícita, backup verificável e plano de rollback, preparar um plano de aplicação. Até lá, manter o checkout P2P bloqueado e não efectuar operações financeiras reais.

## Referências

- [Checklist de release e evidências QA](../qa/RELEASE_QA_CHECKLIST.md)
- [Estado operacional e plano de release](PROJECT_STATUS_AND_RELEASE.md)
- [Arquitectura de pagamentos](../architecture/payments-enterprise.md)

## Actualização operacional — 03-12-2026

Esta secção actualiza o estado de produção depois da revisão do PR #91. As conclusões históricas acima mantêm-se como registo de 02-12-2026.

### Segurança P2P e estado real
- Aplicada em produção a migration estreita `20261202234744_revoke_legacy_p2p_beneficiary_admin_rpcs`.
- Verificado após aplicação: `authenticated` já não tem EXECUTE nas RPCs legadas `admin_add_p2p_beneficiary_account(uuid,text,text,text,text,numeric)` nem `admin_review_p2p_beneficiary_application(uuid,text,text,numeric,numeric,numeric,integer)`.
- Produção tem zero contas P2P de beneficiários, zero candidaturas e zero ordens P2P. `create_p2p_order(uuid,text)` continua sem EXECUTE para `authenticated`.
- `p2p_manual_bank_configuration`, `p2p_fund_traces` e `is_p2p_manual_bank_enabled()` continuam ausentes. A UI do comprador, AdminFinanceControl e a fila P2P em AdminPaymentOperations foram alteradas para falhar em modo fechado e não consultar as tabelas/RPCs P2P quando o gate não existe ou está desligado.
- A migration `20261202143100` já não preenche `user_consent_at` com `created_at`; consentimento só é registado pelo próprio utilizador. A aprovação administrativa requer nível de verificação e referência de evidência. A migration `20261201120000` revoga os RPCs legados de aprovação/criação directa; a revogação foi também aplicada isoladamente em produção pela migration acima.
- O gate manual continua bloqueado até existir provedor de custódia real e aprovação formal. Não activar P2P nem tratar comprovativo ou confirmação do beneficiário como crédito bancário.

### Reconciliação do ledger — estado actualizado
- Ledger remoto: 241 versões, última `20261202234744`.
- Directório local: 238 migrations.
- No diff do PR #91: 36 migrations; 15 IDs têm correspondência exacta no ledger e 21 não têm o mesmo ID.
- Três das 21 diferenças de versão foram mapeadas por nome exacto e efeitos-chave verificados:
  - local `20261202120000_harden_p2p_payment_catalogue_and_reconciliation` → remoto `20261202123954_harden_p2p_payment_catalogue_and_reconciliation`;
  - local `20261202130000_disable_legacy_p2p_marketplace_checkout` → remoto `20261202124339_disable_legacy_p2p_marketplace_checkout`;
  - local `20261202170000_configurable_payment_recipient_workflow` → remoto `20261202154842_configurable_payment_recipient_workflow`.
- Permanecem 18 migrations do diff sem correspondência remota confirmada por conteúdo. No histórico mais amplo, continuam 87 correspondências candidatas entre IDs diferentes; apenas três foram confirmadas por nome/efeitos nesta revisão.
- Permanecem as quatro divergências de conteúdo com o mesmo ID já identificadas: `20261009120808`, `20261101010028`, `20261125082808` e `20261125085228`. As duas últimas fazem parte do diff do PR. A versão local não deve ser tratada como reprodução exacta do SQL que foi aplicado em produção.
- Não executar `supabase db push`, `migration repair` ou renomear migrations até obter e comparar o dump read-only do schema remoto e concluir o mapa histórico.

### Verificações read-only em produção
- Passaram sem excepções: `freight_load_visibility.test.sql`, `payment_catalogue_hardening.test.sql`, `payment_recipient_workflow_settings.test.sql` e o primeiro bloco estrutural read-only de `marketplace_payment_allocations.test.sql`.
- As tabelas RLS sem políticas não concedem SELECT/INSERT/UPDATE a `anon` ou `authenticated`; permanecem privadas para `service_role`.
- `payment_authorized_recipients` tem RLS activo e sem privilégios directos de leitura/escrita para `anon`/ `authenticated`. As RPCs administrativas verificadas chamam `assert_payment_admin()`; as RPCs de checkout verificam `auth.uid()`.
- As políticas de `freight_loads` limitam leitura a participantes e admins; não foi encontrada policy pública `USING (true)`.
- Os dois triggers de `freight_loads.buyer_receipt_confirmed_at` completam a pré-compra e libertam allocations apenas após confirmação do comprador. A confirmação exige comprador atribuído, estado entregue, evidência do motorista e pré-compra paga.
- Os testes comportamentais de allocations/payouts e de entrega criam dados sintéticos; não foram executados em produção. Os ficheiros `marketplace_payment_allocations.test.sql` e `purchase_delivery_evidence.test.sql` passaram a envolver fixtures em `BEGIN`/`ROLLBACK`, para execução repetível em clone isolado.

### Checkout e termos comerciais
- Snapshot de produção: 17 pré-compras; zero payment intents, attempts, allocations, payouts, reconciliações autorizadas e ordens P2P.
- Existe um destinatário AgriLink registado, mas zero destinatários elegíveis (activo e verificado). O checkout permanece bloqueado.
- A tabela de termos contém uma pré-compra não paga com comissão de fornecedor de 10% e comissão de frete de 8,5%. O registo não foi alterado; a aprovação comercial destes valores ainda precisa de confirmação do responsável.
- A última alteração frontend do PR (#91) tem Preview Vercel READY no commit `a241237`. O head actual posterior contém apenas SQL/testes e é intencionalmente ignorado pelo `ignoreCommand` do repositório.
- Lint, TypeScript estrito e 133 testes Vitest foram aprovados anteriormente no head `aede820`; devem ser repetidos no head actual. Os cinco testes SQL isolados anteriores também precisam de ser repetidos após as últimas alterações de consentimento, revogação de RPCs e fixtures transaccionais.

### Próxima acção obrigatória
1. No Codespace, sincronizar a branch e repetir lint, type-check, Vitest e build no SHA actual do PR.
2. Reexecutar os testes SQL comportamentais em clone isolado e guardar os logs com SHA/versão.
3. Recuperar o dump read-only do schema remoto e concluir as 18 versões não mapeadas, as 4 divergências e as 84 correspondências candidatas restantes.
4. Confirmar se 10% fornecedor e 8,5% frete são termos aprovados ou dados de teste.
5. Só depois solicitar revisão final e decidir o merge. Checkout e P2P permanecem fechados.

### Webhook e RPCs legadas — verificação adicional
- `verify_authorized_recipient_payment(uuid)` continua executável por `authenticated`, mas chama `assert_payment_admin()` e termina sempre com `STRUCTURED_BANK_RECONCILIATION_REQUIRED`; não confirma nem marca um pagamento como recebido.
- `admin_complete_p2p_order(uuid,text)` não é executável por `authenticated` e a implementação termina com `STRUCTURED_BANK_RECONCILIATION_REQUIRED`.
- `apply_wallet_payment_webhook(...)` só é executável por `service_role`; a função rejeita qualquer intent com `purpose` não nulo ou sem `wallet_id`. Assim, webhooks de marketplace/P2P não podem ser tratados como carregamentos de carteira.
- O teste read-only `payment_catalogue_hardening.test.sql` foi reforçado para verificar estas três condições, a permissão financeira da reconciliação e a separação payer/reviewer. A versão reforçada foi executada na produção sem excepções.
