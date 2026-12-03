# Administração financeira — catálogo de instituições e contas AgriLink

**Branch:** `feat/admin-bank-catalogue-agrilink-accounts`  
**Estado:** implementação em revisão; não aplicada à base de dados de produção. Os controlos financeiros P0 estão em migration separada, ainda sem validação numa base isolada.

## Objectivo

Disponibilizar um catálogo administrável de instituições e a gestão de destinos oficiais de pagamento da AgriLink. A página administrativa está em `/admindashboard/contas-agrilink`.

## Catálogo inicial

A migração `20261130010000_secure_payment_admin_and_institutions.sql` cria `public.payment_institutions` e semeia:

| Código | Instituição | Tipo |
|---|---|---|
| BIC | Banco BIC | Banco |
| BFA | Banco de Fomento Angola | Banco |
| BAI | Banco Angolano de Investimentos | Banco |
| UNITEL_MONEY | Unitel Money | Carteira móvel |

O catálogo permite criar, editar e arquivar instituições. Uma instituição com contas beneficiárias não arquivadas não pode ser arquivada.

## Autorização

- A rota administrativa exige `manage_payments`; Root Admin mantém o bypass já definido por `has_admin_permission`.
- As RPCs administrativas chamam `assert_payment_admin()` no servidor.
- As tabelas não recebem permissões directas de leitura/escrita para `anon` ou `authenticated`.
- As funções privilegiadas revogam execução de `PUBLIC` e `anon` e concedem execução apenas a `authenticated`.
- O frontend não é a fronteira de segurança: a autorização é repetida nas funções SQL.

## Separação de funções

Cada conta nova regista `created_by`. A verificação exige um utilizador diferente do criador. A activação exige que o utilizador seja diferente do criador e do verificador. Alterações ao canal, identificador, titular ou instituição invalidam a verificação e activação anteriores.

Contas antigas cujo criador não possa ser recuperado de um evento de auditoria `PAYMENT_RECIPIENT_CREATED` ficam com `created_by = NULL` e não podem ser verificadas/activadas. Devem ser recriadas através do fluxo administrativo para estabelecer autoria verificável; não se deve inventar um criador retroactivo.

## Exposição de dados no checkout

A decisão operacional da AgriLink é apresentar aos compradores os dados oficiais de beneficiário necessários para efectuar o pagamento. Essa apresentação continua limitada às RPCs de checkout que seleccionam contas activas e verificadas. A página administrativa apresenta dados completos apenas a quem tenha `manage_payments`.

A exposição pública do beneficiário não autoriza a exposição de PINs, palavras-passe, tokens, credenciais bancárias ou acesso à conta.

## Limites importantes

- A migração não activa automaticamente nenhuma conta.
- A migração não confirma titularidade bancária nem crédito efectivo.
- O comprovativo submetido pelo comprador não prova que o dinheiro entrou na conta.
- A confirmação de pagamento e a conciliação financeira devem continuar a exigir evidência independente do crédito recebido.
- A libertação de valores a fornecedor e motorista continua dependente da confirmação de entrega e da política financeira aprovada.
- Não se deve declarar o checkout pronto para produção até validar o percurso completo e a confirmação real de crédito.

## Verificação pendente

1. Executar a migração numa base de dados local ou branch de desenvolvimento isolada.
2. Executar testes SQL para: utilizador sem permissão, admin sem `manage_payments`, Root Admin, criador a tentar verificar, verificador a tentar activar, terceiro a activar, alteração sensível a invalidar verificação, instituição com conta activa a ser arquivada.
3. Executar `supabase db advisors` e corrigir avisos relevantes.
4. Executar lint, TypeScript e build da aplicação.
5. Testar a página com utilizador autorizado e não autorizado.
6. Rever as RPCs de confirmação de pagamento separadamente; esta alteração não certifica o crédito bancário.
7. Só depois de revisão e autorização explícita, planear aplicação da migração à produção.

## Primeira fase de pagamentos — actualização 30-11-2026

A primeira fase aprovada é exclusivamente **transferência manual** para beneficiário autorizado. A referência ou o comprovativo submetido pelo comprador não confirma crédito: um revisor independente deve conferir o crédito bancário, o montante, a moeda, a referência e o beneficiário. A cobrança automática de marketplace está desactivada; webhooks com finalidade comercial ou P2P não podem ser tratados como carregamento de carteira.

As regras comerciais definidas são comissão AgriLink fixa de 10% sobre produtos e comissão de 8–10% sobre o frete, configurada por operação antes do checkout. A migration proposta guarda as taxas e partes num snapshot imutável, exige frete aprovado, calcula alocações reconciliáveis e regista a reconciliação bancária estruturada. A libertação continua dependente da confirmação do comprador após a entrega; payouts manuais só devem ser marcados como pagos com referência e prova de transferência.

**Validação ainda necessária:** executar a migration e os testes SQL numa base Supabase isolada que reproduza o schema remoto, verificar RLS e concorrência, e rever o bug de exposição de `freight_loads`. TypeScript estrito, lint e testes da aplicação passaram localmente; isso não prova execução SQL nem readiness para produção. Nenhuma migration, conta ou deployment foi aplicado em produção.

## Ficheiros alterados nesta tarefa

- `supabase/migrations/20261130010000_secure_payment_admin_and_institutions.sql`
- `src/features/auth/authorization.ts`
- `src/App.tsx`
- `src/pages/AdminDashboard.tsx`
- `src/pages/AdminBankAccounts.tsx`
- `supabase/migrations/20261130100000_financial_p0_reconciliation_and_snapshot.sql`
- `src/pages/AdminPaymentOperations.tsx`
