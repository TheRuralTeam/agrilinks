# Auditoria P2P — histórico e comprovativos financeiros

**Branch:** `feat/p2p-audit-history-and-receipts`  
**Base:** `feat/admin-bank-catalogue-agrilink-accounts`  
**Estado:** implementação isolada; não aplicada à produção; não integrada na `main`.

## Âmbito desta entrega

1. **Histórico sem limite fixo:** remove o `LIMIT 100` da RPC existente e acrescenta `get_my_p2p_operations_page` com paginação keyset por `created_at,id`. A interface P2P carrega 50 operações de cada vez e permite consultar páginas anteriores.
2. **Comprovativo P2P enriquecido:** a nova RPC `get_p2p_transaction_receipt_v2` acrescenta o titular, canal, moeda e identificador da conta usada na operação. O identificador completo é devolvido ao comprador, beneficiário e administrador; os restantes intervenientes recebem uma versão mascarada.
3. **Arquivo privado e durável:** PDFs são enviados para o bucket privado `financial-receipts`; a tabela `financial_receipt_archives` guarda entidade, proprietário, caminho, data e SHA-256. Os snapshots são append-only por hash. A leitura do Storage e dos metadados passa pela autorização do interveniente.
4. **Comprovativo de reconciliação:** `get_payment_reconciliation_receipt` e `downloadPaymentReconciliationReceipt` produzem um PDF separado com valor creditado, referência bancária, referência do comprador, evidência, data e revisor. A interface de reconciliação tenta gerar e arquivar o documento depois de a RPC de reconciliação confirmar sucesso; uma falha no PDF não reverte nem invalida o crédito já reconciliado.
5. **Comprovativo de payout:** `get_marketplace_payout_receipt` e `downloadMarketplacePayoutReceipt` produzem um PDF por pagamento ao fornecedor ou motorista. Só devolvem dados quando o payout está `paid`; incluem referência da transferência e caminho da prova privada. A função está ligada ao perfil: cada fornecedor/motorista consulta os seus payouts pagos e pode gerar o PDF e consultar versões arquivadas.
6. **Permissões:** as RPCs verificam o vínculo do utilizador à operação. A tabela e o bucket são privados; o upload só aceita pastas do próprio utilizador; a leitura exige relação com a operação ou perfil administrativo.
7. **Testes:** foi acrescentado um teste SQL de contrato para paginação, campos do recibo, separação dos tipos de comprovativo, bucket privado, políticas e ACL. O teste não substitui os testes negativos com identidades reais nem o E2E.

## Contexto de produção que deve ser preservado

- O checkout P2P legado para novas compras do marketplace foi desactivado em produção. Não o reactivar para testar.
- As novas compras usam o fluxo centralizado de pagamento e reconciliação bancária AgriLink.
- O comprovativo enviado pelo comprador nunca confirma, por si só, que o dinheiro entrou na conta.
- Payouts de fornecedor e motorista só podem ser considerados pagos após a transferência real, referência e prova privada registadas.
- Não usar transferências bancárias reais, não alterar saldos e não libertar fundos durante testes.

## Ficheiros principais

- `supabase/migrations/20261202210000_p2p_history_and_financial_receipt_archives.sql`
- `supabase/tests/p2p_history_and_receipt_archives.test.sql`
- `src/features/p2p/p2pReceipts.ts`
- `src/features/p2p/p2pService.ts`
- `src/features/finance/financialReceiptArchive.ts`
- `src/features/finance/financialTransactionReceipts.ts`
- `src/components/finance/FinancialReceiptArchiveHistory.tsx`
- `src/pages/P2PBeneficiary.tsx`
- `src/pages/AdminManualPaymentReconciliation.tsx`

## Plano obrigatório de validação antes de produção

### A. SQL / migração
- Aplicar apenas numa base de testes descartável com as migrations da branch.
- Executar `supabase/tests/p2p_history_and_receipt_archives.test.sql`.
- Confirmar que o bucket `financial-receipts` permanece privado.
- Confirmar que não existe `LIMIT 100` na RPC sem paginação.
- Confirmar que as páginas adjacentes não repetem nem saltam registos quando vários eventos têm o mesmo timestamp.
- Confirmar que os arquivos são imutáveis e que a listagem ordena por data descendente.

### B. Matriz de autorização negativa/positiva
Usar contas de teste distintas e operações sintéticas numa base descartável:
- Comprador: pode consultar a própria operação, histórico, conta usada e comprovativos; não pode consultar operação de outro comprador.
- Beneficiário P2P: pode consultar operações atribuídas; não pode consultar operações de outro beneficiário.
- Fornecedor: pode consultar operações ligadas aos seus produtos; não pode consultar outras operações.
- Motorista: pode consultar apenas os comprovativos de payout que lhe pertencem.
- Administrador: pode consultar operações e comprovativos dentro das permissões administrativas.
- Anónimo: não pode executar RPCs nem ler metadados/ficheiros privados.
- Utilizador autenticado sem vínculo: recebe `*_FORBIDDEN` e não obtém URL assinado.

### C. Teste funcional sem movimentação bancária
1. Criar uma pré-compra e operação de pagamento sintéticas na base descartável.
2. Simular o registo de reconciliação através de fixture de teste — nunca confirmar crédito numa conta bancária real.
3. Gerar o PDF de reconciliação e confirmar referências, valor, moeda, data, estado e revisor.
4. Criar uma alocação e payout sintéticos em estado não pago; confirmar que o PDF de payout é recusado.
5. Na fixture, marcar o payout como pago com referência e prova de teste no bucket privado; gerar o PDF separado para fornecedor e motorista.
6. Confirmar que o comprador não consegue descarregar comprovativos de payout alheios e que o fornecedor/motorista não conseguem consultar o comprovativo de reconciliação de outro comprador.
7. Gerar dois snapshots do mesmo recibo, confirmar hashes e versões arquivadas; descarregar ambos como interveniente autorizado.
8. Eliminar a fixture com rollback/ambiente descartável; não tocar em registos de produção.

### D. Build e integração
- Executar typecheck, lint, testes unitários, testes SQL e build.
- Rever a interface de arquivo para garantir que os históricos P2P, reconciliação e payout estão disponíveis nos perfis correctos.
- Confirmar os checks do PR.
- Só depois integrar na branch financeira; a integração dessa branch com `main` exige uma revisão separada.

## Limitações conhecidas desta entrega

- O PDF de payout está ligado à lista `MyMarketplacePayoutReceipts` no perfil; a lista consulta apenas payouts do próprio utilizador e só permite gerar recibos quando o estado está `paid`.
- A consulta de arquivos antigos está ligada às operações P2P e aos payouts no perfil. O histórico de comprovativos de reconciliação está ligado ao perfil através da RPC `get_my_payment_reconciliation_receipts`. A paginação keyset de 50 registos está exposta na lista geral de operações P2P; a fila operacional do beneficiário permanece separada e filtrada pelo seu `beneficiary_id`.
- O teste SQL acrescentado é de contrato/ACL e inclui a validação da migration corrigida, do snapshot imutável em `p2p_fund_traces`, da consistência do cursor e da restrição de `p_uid` a `auth.uid()`. A matriz real de permissões e o E2E ainda não foram executados.
- A migration ainda não foi aplicada a qualquer ambiente. O bucket, tabelas e RPCs só existirão depois da aplicação controlada da migration.
