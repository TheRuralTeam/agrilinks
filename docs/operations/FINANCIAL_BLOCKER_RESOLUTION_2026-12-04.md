# Resolução do bloqueio financeiro — 2026-12-04

## Resultado executivo

O bloqueio não é uma simples flag desligada. Há dois caminhos de pagamento distintos:

1. **Transferência para beneficiário oficial AgriLink com revisão manual:** o backend já tem RPCs para criar intenção, guardar snapshot financeiro, receber referência do comprador e exigir confirmação administrativa de crédito bancário independente. Este caminho pode ser operacionalizado sem fingir que existe uma API bancária.
2. **Confirmação automática por PSP/banco:** não está operacional. A registry de adaptadores está vazia e não existe integração autenticada/validada para Multicaixa Express ou Unitel Money. Não activar esses registos como se fossem integrações reais.

O P2P manual entre utilizadores é outro produto/fluxo e permanece fechado pelo gate de custódia/compliance. Não deve ser usado como atalho para pagamentos do marketplace.

## Evidência de produção (consultas read-only, 2026-12-04)

- \`payment_providers\`: \`agrilink_authorized_recipient\` está disabled e fora de test mode; \`multicaixa_express\` e \`unitel_money\` estão disabled e em test mode.
- A registry \`supabase/functions/_shared/payments/registry.ts\` contém \`const adapters: PaymentProviderAdapter[] = []\`. A Edge Function \`create-payment-intent\` devolve 503 quando não existe adaptador para o provider solicitado.
- Existe exactamente um registo em \`payment_authorized_recipients\`; está inactivo, sem verificação e sem \`created_by\`. O registo é legado e não pode passar a activado, porque a política exige autoria auditável.
- As instituições BIC, BFA, BAI, Unitel Money, Multicaixa Express, Afrimoney e PayPay estão no catálogo e activas. Isso significa que o catálogo existe; não significa que as integrações de pagamento estejam prontas.
- As RPCs administrativas \`admin_create_payment_recipient\`, \`admin_verify_payment_recipient\` e \`admin_set_payment_recipient_active\` existem. O fluxo exige três identidades autenticadas distintas: criador, verificador e activador. A verificação exige referência de evidência.
- \`get_marketplace_checkout_summary\` só devolve checkout pronto com beneficiário activo, verificado, não arquivado e dentro do limite.
- \`create_authorized_recipient_payment_intent\` exige pré-compra aceite, frete aprovado por comprador e fornecedor, motorista atribuído, termos financeiros, beneficiário elegível e chave de idempotência. Congela snapshot de produto, frete, fornecedor, motorista, comissões, moeda AOA e beneficiário.
- \`admin_confirm_authorized_recipient_payment\` exige referência de crédito bancário, montante exacto, moeda, destinatário, data de crédito e referência de evidência. Rejeita divergências e repetições; cria reconciliação e só então marca a intenção e pré-compra como pagas.
- \`verify_authorized_recipient_payment\` foi endurecida para falhar com \`STRUCTURED_BANK_RECONCILIATION_REQUIRED\`; não deve ser usada como atalho.

## Acções já concluídas nesta resolução

- Inspecção read-only dos registos, esquema, permissões e definições das RPCs de produção.
- Confirmação de que o beneficiário antigo não pode ser activado com segurança por falta de \`created_by\`.
- Confirmação de que o fluxo manual estruturado já existe e que a confirmação simples/legada não consegue marcar pagamentos como pagos.
- Confirmação de que a registry automática está vazia; não foi inventada nem activada qualquer integração.
- Nenhuma linha, segredo, configuração, migration ou deployment de produção foi alterado.

## Procedimento operacional para desbloquear o caminho manual

1. No painel Admin, abrir **Administração financeira → Bancos e contas beneficiárias**.
2. Criar um **novo** registo para a conta oficial AgriLink. Não editar nem tentar activar o registo legado. Seleccionar instituição, canal, titular legal exacto, identificador bancário e limite apropriado. Introduzir os dados apenas no painel autenticado, nunca em chat, issue ou log.
3. O criador regista uma referência de evidência de titularidade (documento/declaração bancária ou confirmação institucional rastreável).
4. Um segundo administrador, diferente do criador, verifica a titularidade e associa a referência da evidência.
5. Um terceiro administrador, diferente dos dois anteriores, activa a conta. Se qualquer dado sensível mudar, a verificação e activação são invalidadas e o ciclo recomeça.
6. Confirmar que o checkout passa de \`WAITING_PAYMENT_RECIPIENT\` para \`READY\` apenas numa pré-compra elegível, com cotação final de frete aprovada e termos financeiros existentes.
7. Executar teste controlado com contas sintéticas e transferência de valor mínimo apenas após autorização explícita do responsável financeiro. O Admin deve verificar o crédito no portal/extracto bancário e registar referência externa, valor exacto, AOA, destinatário, data e evidência.
8. Confirmar que a intenção fica reconciliada, o histórico guarda o evento e as alocações permanecem bloqueadas até às provas logísticas e confirmação de recepção previstas.

## O que continua bloqueado por dependências externas

- Não há dados completos e comprovados da conta bancária oficial no registo actual; a conta antiga não tem instituição associada nem autoria auditável.
- A titularidade/mandato da conta oficial deve ser verificada por documento ou confirmação bancária independente. O nome do titular no registo legado não é prova suficiente de titularidade corporativa ou mandato de cobrança.
- Não foi identificado um contrato/API, sandbox, credenciais, assinatura de webhook e consulta de estado para um PSP/banco. Portanto, Multicaixa Express e Unitel Money continuam indisponíveis para confirmação automática.
- P2P entre utilizadores continua fechado até existir enquadramento de custódia/compliance e aprovação formal da política aplicável.

## Critérios de aceitação

- [ ] Novo beneficiário com instituição, titular e identificador correctos.
- [ ] Referência de evidência de titularidade registada.
- [ ] Criador, verificador e activador são três utilizadores Auth distintos.
- [ ] Checkout só apresenta o beneficiário activo/verificado e o snapshot fica imutável.
- [ ] Comprovativo do comprador não altera o estado para pago.
- [ ] Apenas reconciliação administrativa de crédito real com evidência estruturada confirma o pagamento.
- [ ] Repetir a reconciliação não duplica movimentos.
- [ ] Alocações de fornecedor/motorista não são libertadas pela confirmação financeira isolada; aguardam todos os gates logísticos.
- [ ] Nenhum provider automático aparece como activo até existir adaptador real e sandbox validado.

## Decisão de segurança

Não alterar \`enabled\` para true nos providers Multicaixa Express/Unitel Money sem adaptador real, nem activar o provider oficial para simular uma API. O checkout manual é governado pelo estado do beneficiário verificado. Não abrir P2P nem libertar fundos como consequência de um comprovativo ou de uma flag administrativa.
