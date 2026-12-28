# Unitel Money KWIK B2C — integração AgriLink

## Estado desta entrega

Foi adicionada uma camada de contrato e validação para o serviço KWIK B2C descrito na documentação Unitel, versão 1.0.

**Esta entrega não inicia transferências e não activa pagamentos reais.** O módulo ainda não está ligado ao painel administrativo nem ao ciclo de vida de `marketplace_payouts`. A integração operacional depende dos parâmetros QAS/Produção, Short Code autorizado e confirmação do mecanismo de autenticação pela Unitel.

## Contrato implementado

Ficheiro: `supabase/functions/_shared/payouts/unitelKwikB2C.ts`

- Constrói o payload `IndividualB2CPaymentKWIK` com os nomes de campos documentados.
- Normaliza montantes AOA para duas casas decimais.
- Valida IBAN angolano com checksum ISO 13616 (mod-97).
- Exige identificador `OriginatorConversationID` único fornecido pelo chamador.
- Constrói o endpoint apenas a partir de uma BASE_URL HTTPS explicitamente configurada.
- Interpreta o resultado pelo campo `ResultCode`, não pelo HTTP status.
- Exige correspondência do `OriginatorConversationID` na resposta.
- Classifica ausência de resposta ou identificador divergente como `reconciliation_required`, nunca como sucesso ou falha definitiva.

Testes de contrato: `src/features/payments/unitelKwikB2C.test.ts`.

## Regras de segurança e integração

1. Não repetir automaticamente uma operação após timeout ou resposta ausente. Primeiro é necessário obter confirmação do estado por um mecanismo oficialmente suportado pela Unitel.
2. Não marcar `marketplace_payouts` como `paid` com base apenas em HTTP 200.
3. Antes de enviar, o backend deve validar que o payout está em estado elegível, que o beneficiário está verificado e que o IBAN privado pertence ao beneficiário desse payout.
4. O montante e a moeda devem vir do registo de payout no servidor; nunca do browser.
5. `ShortCode` e `BASE_URL` devem ser configurados como secrets/variáveis de ambiente no Supabase, nunca no frontend ou neste repositório.
6. A documentação KWIK B2C apresentada não especifica OAuth, assinatura, token ou headers de autenticação. Não adicionar autenticação presumida. Confirmar com a Unitel antes de activar chamadas reais.
7. O registo de correlação deve guardar `OriginatorConversationID`, `ConversationID`, `TransactionID`, `ResultCode` e timestamps, sem guardar credenciais nem expor IBAN completo nos logs.
8. A confirmação do resultado deve produzir comprovativo de transferência consultável no histórico financeiro e preservar a auditoria administrativa existente.

## O que falta para fechar a integração

- URL QAS e URL Produção completas.
- Short Code real e autorizado da AgriLink.
- Confirmação formal do método de autenticação, headers e eventual allowlist de IP.
- Credenciais/certificados, se aplicáveis, através de canal seguro.
- Procedimento oficial de consulta/reconciliação KWIK B2C após timeout.
- Confirmação de limites, taxas, horários e requisitos de homologação.
- Testes QAS de sucesso, rejeição, timeout, duplicação e IBAN inválido.
- Depois da homologação QAS: configurar Produção e activar o envio real com autorização da Unitel.

## Separação de serviços

- **Buy Goods:** cobrança de compradores (entrada de fundos na AgriLink).
- **KWIK B2C:** transferência da AgriLink para um beneficiário bancário (saída de fundos).

Os dois serviços não devem partilhar estados financeiros nem assumir que uma confirmação de um deles liquida automaticamente o outro.
