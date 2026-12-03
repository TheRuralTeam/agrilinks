# AgriLink — actualização de implementação financeira P0
**Data:** 2 de Dezembro de 2026
**Branch:** `feat/admin-bank-catalogue-agrilink-accounts`

## Trabalho concluído nesta actualização

- Criada uma página protegida de reconciliação manual em `/admindashboard/reconciliacao-pagamentos`, protegida por `manage_payments`.
- A página consulta `admin_list_pending_manual_payment_reconciliations` e usa `admin_confirm_authorized_recipient_payment`; exige referência do crédito bancário, montante, moeda, data/hora e referência de evidência.
- A gestão de contas passou a exigir instituição activa compatível com o canal seleccionado.
- O catálogo inclui Multicaixa Express, Afrimoney e PayPay, além de BIC, BFA, BAI e Unitel Money.
- A alteração de código/tipo de uma instituição fica bloqueada enquanto existirem contas associadas.
- Referências de crédito bancário passam a ter unicidade por conta beneficiária.
- Transições de payout passam a exigir `assert_payment_admin()`, em vez de papel de administrador genérico.
- A função legada `admin_complete_p2p_order` deixa de poder concluir pagamentos sem reconciliação estruturada; o botão correspondente foi removido do ecrã P2P.
- Adicionados testes SQL de regressão para permissões, unicidade e correspondência canal/instituição.

## Factos confirmados na produção antes desta actualização

- Project ref Supabase: `oqcrfqtlfqwrxxmsjpaf`.
- Já existem as RPCs de reconciliação e gestão do catálogo, incluindo `admin_confirm_authorized_recipient_payment`, `admin_list_pending_manual_payment_reconciliations` e `admin_transition_marketplace_payout`.
- A tabela `authorized_payment_reconciliations` está vazia na consulta de auditoria.
- Existe um registo legado em `payment_authorized_recipients`, sem associação bancária; não foi activado nem alterado.
- BIC, BFA, BAI e Unitel Money estão activos no catálogo.
- A migração `20261130010000_secure_payment_admin_and_institutions` não aparece no histórico `supabase_migrations.schema_migrations`, embora os objectos correspondentes existam. É necessário reconciliar o histórico com o estado real antes de aplicar novamente essa migração.

## Bloqueios ainda abertos — não declarar produção concluída

1. O check Vercel da branch reportou sucesso no commit `d98b67a`; isso confirma o preview build, mas não substitui type-check, lint e QA funcional por perfil.
2. Validar a nova migração num ambiente isolado antes de produção.
3. Verificar se a constraint de unicidade e os grants ficam correctos após a migração.
4. A suite SQL `payment_catalogue_hardening.test.sql` foi executada na produção sem erro; ainda falta QA funcional da rota com um utilizador financeiro autorizado e testes negativos com admin genérico/utilizador comum.
5. Confirmar os detalhes bancários e executar o processo de criação, verificação por segundo actor e activação por terceiro actor. Nenhuma conta foi activada.
6. Rever a política de payout: a prova de transferência tem de ser real, privada e validada antes de marcar como pago.
7. O acesso Vercel ao projecto da equipa `agrilink-s-projects` não está autorizado nesta ligação; a publicação de produção não pode ser confirmada nem executada sem esse acesso.
8. A branch contém 44 commits à frente de `main`; não fazer merge integral sem rever todos os ficheiros e a origem de cada alteração.

## Sequência de release

1. Executar CI e corrigir todos os erros.
2. Testar a migração em base descartável e comparar schema/migration ledger.
3. Fazer revisão do diff completo contra `main`.
4. Abrir PR com checklist de segurança e aprovação.
5. Aplicar apenas migrações aprovadas, uma vez, após backup e confirmação do ledger.
6. Publicar a versão aprovada no Vercel Production.
7. Testar a reconciliação com uma operação controlada e autorizada; não activar contas sem segregação de funções.


## Aplicação em produção — verificada em 2 de Dezembro de 2026

A migração `20261202120000_harden_p2p_payment_catalogue_and_reconciliation` foi aplicada ao projecto Supabase `oqcrfqtlfqwrxxmsjpaf` e aparece no ledger com versão `20261202123954`.

Verificações read-only após a aplicação:
- A função `admin_complete_p2p_order` deixou de estar executável por `authenticated`.
- `admin_confirm_authorized_recipient_payment` e `admin_transition_marketplace_payout` continuam executáveis por `authenticated`, mas ambas exigem `assert_payment_admin()` no servidor.
- Catálogo activo: BIC, BFA, BAI, Unitel Money, Multicaixa Express, Afrimoney e PayPay.
- Índice único de referência bancária por conta beneficiária presente.
- Contas beneficiárias: 1 registo legado, 0 activos e 0 verificados. Nenhuma conta foi activada.

**Limite:** a migração de hardening está em produção; a nova interface React ainda precisa de validação de build/QA e publicação no domínio Production. A confirmação de crédito só pode ser executada por um utilizador com `manage_payments`, depois de consultar o registo bancário independente.


## Validação adicional — 2 de Dezembro de 2026

- Check Vercel no commit `d98b67aefbd13881a4713a8a2b8fb922991dcc12`: `success` (preview).
- Teste SQL de regressão `supabase/tests/payment_catalogue_hardening.test.sql`: executado na base de produção sem excepções.
- Pull request existente: [#91 — catálogo financeiro AgriLink](https://github.com/TheRuralTeam/agrilinks/pull/91), mantido em draft.
- A branch está 56 commits à frente de `main`; a integração continua sujeita à revisão do diff completo. Não foi feito merge para `main`.


## Desactivação do checkout P2P legado — verificada

- Aplicada a migração `20261202130000_disable_legacy_p2p_marketplace_checkout`; ledger version `20261202124339`.
- A RPC `create_p2p_order(uuid,text)` deixou de estar executável por `authenticated`; novas compras não podem ser encaminhadas para contas de beneficiários externos.
- O ecrã P2P orienta compradores para `/minhas-compras`, onde devem utilizar as contas oficiais AgriLink.
- As operações P2P históricas continuam visíveis para consulta, mas o atalho administrativo de conclusão permanece desactivado.
- A suite estrutural de regressão foi novamente executada na produção sem excepções, incluindo a verificação de que `create_p2p_order` e `admin_complete_p2p_order` não são executáveis por `authenticated`.


## Estado final desta sessão

- Último commit do código: `05cd09f5f1af718385530efd6975608004d8325f`.
- Check de estado Vercel nesse commit: `success`.
- A ligação Vercel não conseguiu resolver um projecto ligado ao repositório para abrir um cartão de preview; o URL Production e a publicação final não puderam ser verificados.
- PR #91 permanece aberto em draft, apontado à branch de integração `feat/complete-purchase-delivery-lifecycle`; não foi feito merge para `main`.
- A base de dados está endurecida, mas o frontend novo ainda não está confirmado em Production.
