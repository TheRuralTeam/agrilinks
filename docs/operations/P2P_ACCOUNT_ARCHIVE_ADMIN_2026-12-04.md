# Administração de contas P2P — arquivo seguro (2026-12-04)

## Objectivo

Disponibilizar na Administração financeira a remoção operacional de contas bancárias de beneficiários P2P sem apagar registos nem alterar transacções históricas.

## Separação dos catálogos

Esta alteração incide exclusivamente sobre `public.p2p_beneficiary_accounts` (contas bancárias de beneficiários P2P, geridas no módulo de Administração financeira). Não altera `public.payment_authorized_recipients`, que representa os destinos oficiais de recebimento AgriLink e é gerido separadamente em `/admindashboard/contas-agrilink`; esse catálogo já possui a sua própria RPC de arquivo `admin_archive_payment_recipient`.

## Comportamento implementado

- A página financeira lista contas P2P, incluindo contas arquivadas, e apresenta o estado e motivo do arquivo.
- A acção administrativa exige motivo (4–500 caracteres) e confirmação explícita.
- A RPC exige sessão autenticada e `manage_payments` ou root admin.
- O arquivo é soft-delete: `active=false`, `archived_at`, `archived_by`, `archive_reason`.
- Os dados de identidade e verificação da conta são preservados para recibos e auditoria.
- O evento `admin.beneficiary_account.archived` é registado em `p2p_audit_logs`.
- A unicidade do destino bancário é parcial: não permite duplicados activos, mas permite voltar a registar o mesmo destino depois de arquivado, preservando a linha antiga para auditoria.
- A RPC bloqueia contas referenciadas por qualquer pedido cujo estado não seja terminal (`completed`, `cancelled`, `expired`, `rejected`, `refunded`) e contas de beneficiários com matches ainda oferecidos no mesmo canal.
- Um trigger impede reactivação, remoção dos metadados de arquivo e alteração dos dados bancários de uma conta arquivada.
- A listagem de revisão, a verificação de novas contas, a consulta de instruções e as leituras de auto-serviço excluem contas arquivadas.
- A verificação histórica (`verified_at` / `verified_by`) não é apagada; o arquivo é um estado separado.

## Concorrência

A RPC de arquivo bloqueia a linha da conta com `FOR UPDATE`. Os fluxos de atribuição e submissão de pagamento bloqueiam a mesma linha com `FOR SHARE`. Assim:
- se a operação financeira obtiver primeiro o bloqueio, o arquivo aguarda e depois detecta o pedido não terminal;
- se o arquivo obtiver primeiro o bloqueio, o fluxo financeiro só prossegue depois e encontra a conta inactiva/arquivada.

O trigger de atribuição financeira continua a exigir conta activa e verificada.

## Migrations

- `20261008124444_restore_api_rate_limit_function.sql`: recupera a função de rate-limit que existia em produção mas não estava representada no histórico local, antes da migration de ACL `20261008124445`.
- `20261008130000_restore_p2p_marketplace_schema_baseline.sql`: repõe o baseline P2P que estava arquivado e era necessário para a reconstrução limpa. É estritamente condicional: se `p2p_beneficiary_accounts` já existir (como em produção), não altera tabelas, permissões nem políticas.
- `20261204170000_admin_archive_p2p_beneficiary_accounts.sql`: metadados, RPCs administrativas, bloqueio de operações em curso e trigger terminal.
- `20261204170100_p2p_archived_account_selection_guards.sql`: remove contas arquivadas das filas de revisão, verificação e instruções de pagamento.

## Repositório móvel

A revisão do branch móvel `fix/freight-state-machine-parity-20261204` encontrou apenas componentes do pagamento do marketplace (`PaymentSheet.tsx`, `src/lib/payments.ts`), sem ecrã nem serviço de gestão de contas bancárias P2P. Não foi criada uma acção de arquivo no mobile porque a gestão destas contas pertence ao painel web administrativo. O mobile não deve seleccionar nem expor contas P2P de beneficiários para checkout do marketplace.

## Validação obrigatória antes de produção

1. CI web: TypeScript, lint, testes unitários, build e testes SQL isolados.
2. Replay Supabase desde base vazia, incluindo as migrations antigas e as três migrations acima.
3. Testes de autorização (anon, utilizador autenticado sem permissão, admin financeiro e root admin).
4. Testes de arquivo com conta activa, inactiva, verificada, não verificada, já arquivada e conta inexistente.
5. Re-registo do mesmo identificador bancário após arquivo, confirmando que a nova linha fica independente e a antiga permanece imutável.
5. Testes com pedidos em estados não terminais e terminais.
6. Teste concorrente de atribuição de conta versus arquivo.
7. Confirmar que recibos, comprovativos e reconciliação históricos continuam acessíveis depois do arquivo.
8. Reconciliar o ledger de produção migration-a-migration antes de qualquer `db push`.

## Limites operacionais

Esta alteração foi preparada em branch de trabalho. Não foi executado `db push`, `migration repair`, alteração de dados de produção, activação do gate P2P, pagamento real, merge para `main` ou deploy.
