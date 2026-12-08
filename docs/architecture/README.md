# Arquitectura da AgriLink

Esta pasta regista decisões arquitecturais relevantes e os seus motivos. O objectivo é tornar explícitos os contratos entre frontend, backend, base de dados, integrações e operação.

## Princípios

1. **Separação de responsabilidades:** UI, serviços de domínio, persistência e integrações não devem concentrar regras críticas numa única camada.
2. **Autoridade no servidor:** autenticação, autorização, validação financeira e transições críticas são impostas no backend e na base de dados; esconder botões não é controlo de acesso.
3. **Estados independentes:** estado comercial, financeiro e logístico evoluem por regras próprias e evidência própria.
4. **Idempotência:** operações repetíveis (webhooks, retries, notificações, alocações e sincronização) precisam de chaves e garantias explícitas contra duplicação.
5. **Auditabilidade:** decisões sensíveis registam actor, instante, entidade afectada, resultado e referência de evidência, sem copiar segredos para logs.
6. **Privacidade por desenho:** minimização de dados, RLS, retenção definida e acesso proporcional à função.
7. **Falhar em segurança:** ausência de configuração, prova ou autorização não deve ser interpretada como sucesso.
8. **Compatibilidade evolutiva:** alterações de schema devem ser aditivas quando possível, com migrações correctivas e plano de transição.

## Contexto de domínio

A AgriLink liga compradores, fornecedores, motoristas e administradores num marketplace AgriTech. O ciclo operacional cruza três dimensões que não devem ser confundidas:

- **Comercial:** intenção, proposta, aceitação, cancelamento e encomenda.
- **Financeira:** instrução de pagamento, confirmação independente de crédito, alocação, reconciliação e liquidação.
- **Logística:** atribuição, recolha, trânsito, evidência de entrega e recepção.

Uma transição numa dimensão não pode avançar automaticamente outra sem uma regra de domínio explícita e evidência válida.

## Registo de decisões (ADRs)

Cada decisão importante deve ser documentada num ficheiro `NNNN-titulo-curto.md`, usando o modelo [ADR template](../templates/ADR_TEMPLATE.md).

Estados possíveis: **Proposta**, **Aceite**, **Rejeitado**, **Substituído**.

Não documentar uma proposta como decisão aceite sem aprovação técnica/operacional explícita.
