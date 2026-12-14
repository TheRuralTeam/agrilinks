# Revisão administrativa de custódia — AgriLink

## Objectivo

Garantir que um destino de recebimento só pode ser apresentado no checkout depois de a conta, a titularidade e o enquadramento de custódia terem sido verificados por intervenientes independentes. O preenchimento do formulário nunca equivale a aprovação bancária.

## Estados do processo

- `not_configured`: não existe enquadramento submetido.
- `pending_review`: o administrador registou o modelo e os dados de titularidade; aguarda outro administrador.
- `approved`: revisão independente concluída, com referência, fundamentação e documento de evidência privado.
- `needs_information`: falta documentação ou esclarecimento; destino permanece indisponível.
- `rejected`: evidência insuficiente ou incompatível; destino permanece indisponível.
- `suspended`: aprovação suspensa; a verificação é revogada e o destino fica desactivado.

## Modelos suportados

- `agrilink_account`: conta titulada pela entidade AgriLink.
- `licensed_partner`: conta de parceiro financeiro autorizado, com identificação legal do parceiro.
- `authorized_representative`: conta de representante autorizado, com identificação do titular bancário e da entidade representada. A aprovação exige correspondência entre o titular bancário e o titular declarado.

## Separação de funções

1. Um administrador configura o enquadramento de custódia.
2. Outro administrador, diferente do configurador, revê a documentação e decide.
3. A activação do destino continua a ser uma etapa separada, sujeita aos controlos de verificação e activação de contas já existentes.

A RPC de revisão valida novamente permissões e separação de funções no servidor. A interface não é a fronteira de segurança.

## Evidência e auditoria

- A aprovação exige referência documental, fundamentação e anexo PDF/JPG/PNG/WEBP até 10 MB.
- Os ficheiros são guardados no bucket privado `payment-custody-evidence`.
- Só administradores com `manage_payments` podem carregar ou consultar evidências.
- O cliente não tem permissão para apagar evidências.
- Cada configuração e decisão gera evento append-only em `private.payment_recipient_custody_events`.
- A página administrativa permite consultar o histórico e abrir links temporários assinados para os documentos.

## Regras de elegibilidade

- Configurar novamente os dados invalida a aprovação anterior e desactiva o destino.
- Rejeitar, pedir informação ou suspender limpa a verificação e desactiva o destino.
- A aprovação não activa automaticamente a conta: verificação da conta e activação permanecem etapas distintas.
- O checkout só recebe destinos que tenham a verificação de custódia persistida e os restantes requisitos financeiros cumpridos.

## Limites operacionais

A revisão administrativa é uma verificação documental humana. Não representa ligação directa ao banco, confirmação de saldo, confirmação de crédito ou garantia de custódia legal. A confirmação de crédito continua a exigir reconciliação bancária independente.

## Validação técnica

A migração `20261214150000_expand_admin_custody_review_workflow.sql` e os testes `admin_custody_review_workflow.test.sql` e `admin_custody_review_workflow_runtime.test.sql` devem passar em clean replay e CI antes de qualquer aplicação à produção. Não aplicar esta migração isoladamente sem aplicar previamente as migrações dependentes da branch, reconciliar o ledger e cumprir o runbook de backup/restauro.
