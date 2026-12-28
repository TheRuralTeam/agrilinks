# Unitel Money KWIK B2C — integração AgriLink

## Estado técnico

A AgriLink já tem o contrato KWIK B2C, persistência de tentativas, Edge Function administrativa publicada e fila de repasses integrada no painel financeiro.

**O envio real está protegido por configuração:** a função só reserva um repasse quando existem a URL QAS/Produção e o Short Code oficial da AgriLink nos secrets do Supabase. Nenhuma transferência real foi iniciada durante esta implementação.

## Componentes implementados

- `supabase/functions/_shared/payouts/unitelKwikB2C.ts`: contrato e testes do pedido/resposta, validação do IBAN angolano (ISO 13616 mod-97), montante AOA e endpoint HTTPS.
- `supabase/functions/admin-unitel-kwik-b2c-payout/index.ts`: Edge Function protegida por JWT e permissão `manage_payments`.
- `src/components/admin/AdminUnitelKwikPayouts.tsx`: fila e operação de repasses Unitel no painel administrativo.
- `src/features/payments/unitelKwikB2C.test.ts`: testes do contrato.
- `private.unitel_kwik_b2c_payout_transactions`: ledger privado de tentativas, sem armazenar IBAN completo.
- RPCs restritas ao service role para reservar o repasse, persistir a resposta e finalizar o pagamento; RPC administrativa para consultar rastreio mascarado.

## Fluxo de execução

1. O administrador com permissão `manage_payments` selecciona um repasse elegível.
2. O backend valida que o repasse está em `awaiting_manual_payout`, que a allocation está disponível, que o beneficiário bancário está verificado e que o IBAN privado é válido.
3. O backend reserva o repasse como `processing`, cria um `OriginatorConversationID` único e envia o JSON `IndividualB2CPaymentKWIK` ao endpoint configurado.
4. A resposta é interpretada por `ResultCode`, nunca pelo HTTP 200 isoladamente.
5. `ResultCode = 0` com `TransactionID` correspondente finaliza o repasse como `paid`, grava a referência Unitel e a auditoria.
6. Um `ResultCode` diferente de zero, com correlação válida, marca a tentativa como falhada. Só uma recusa definitiva permite nova tentativa manual.
7. HTTP 422 com ResultCode devolvido é tratado como recusa de validação/eligibilidade e permite nova tentativa manual após correcção. Timeout, ausência de resposta, HTTP 500, falta de correlação ou falha na finalização interna deixam o repasse em reconciliação. Não existe retry automático.

## Segurança

- IBAN completo é lido apenas da tabela privada existente e transmitido server-to-server; não é enviado ao browser nem guardado no ledger de tentativas.
- O painel mostra apenas titular, montante, estado e referência; o rastreio mostra identificadores, códigos e os últimos quatro dígitos do IBAN.
- Short Code e BASE_URL são lidos de secrets do Supabase, nunca do frontend ou do Git.
- A documentação KWIK B2C fornecida só especifica os headers `Content-Type: application/json` e `Accept: application/json`. Não foi inventado OAuth, assinatura ou token. A Unitel deve confirmar se existem requisitos adicionais.
- A função está publicada com verificação JWT activa. As RPCs de reserva, gravação e finalização são executáveis apenas por `service_role`; a RPC de rastreio exige autorização financeira administrativa.
- Buy Goods e KWIK B2C mantêm fluxos independentes: Buy Goods recebe pagamentos; KWIK B2C executa transferências de saída.

## Configuração ainda necessária

Secrets no Supabase (não no repositório):

- `UNITEL_KWIK_BASE_URL`: URL base QAS para homologação; trocar para a base de Produção apenas após aprovação.
- `UNITEL_KWIK_SHORT_CODE`: Short Code oficial da AgriLink autorizado para KWIK B2C.

Antes da produção, obter da Unitel:
- URL QAS e Produção completas.
- Short Code atribuído e confirmação de autorização KWIK B2C.
- Confirmação de autenticação, headers, certificados e allowlist de IP, se aplicável.
- Procedimento oficial de consulta/reconciliação após timeout ou resposta perdida.
- Limites, taxas, horários, condições comerciais e critérios de homologação.

## Verificação pendente

- CI e replay limpo das migrations no GitHub Actions.
- Testes QAS de sucesso, recusa, timeout, duplicação e IBAN inválido.
- Confirmação da Unitel sobre consulta de estado KWIK B2C.
- Configuração de Produção e activação após homologação.

A API está preparada no lado AgriLink, mas não deve ser considerada operacional em produção até concluir estes pontos.
