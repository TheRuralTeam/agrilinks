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
