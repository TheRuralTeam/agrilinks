# AgriLink — Business Flows e contratos funcionais

## 1. Princípios

Os fluxos são contratos a validar contra código, RPCs, migrations e regras comerciais atuais; não provam que cada percurso esteja ativo ou pronto para produção.

## 2. Papéis

Agricultor/fornecedor gere publicações próprias; comprador pesquisa e gere compras; agente acompanha referências elegíveis; motorista gere veículos/cargas/entregas atribuídas; administrador atua apenas com permissões explícitas. Backend e RLS aplicam as permissões, não apenas a navegação.

## 3. Publicação de produto

Autenticar; validar papel, campos, unidade, quantidade, preço, localização e imagens no servidor; gravar com estado inicial controlado; aplicar moderação; calcular disponibilidade/reservas no servidor; auditar alterações. Não confiar em preço ou stock enviados pelo browser.

## 4. Carrinho, cotações e checkout multi-fornecedor

Contrato-alvo:
1. Comprador seleciona produtos/quantidades.
2. Servidor revalida preço, disponibilidade, unidade, mínimo e fornecedor.
3. Criar grupo de checkout.
4. Separar uma encomenda por fornecedor.
5. Congelar snapshot de linhas, preços, unidades, taxas, frete, destino e condições.
6. Validar cotação aprovada e condições de pagamento antes de criar intenção financeira.
7. Usar idempotency key.
8. Notificar comprador e fornecedores.

Distinguir checkout group, encomendas, itens, cotação, payment intent, tentativas, transações e entregas. Cada fornecedor vê apenas a sua parte.

## 5. Pagamento

Estados devem ser definidos no contrato real; exemplos conceptuais: aguardando instruções, transferência submetida, em revisão, confirmado, falhado, expirado, reembolsado. Prova não equivale a crédito confirmado. Reconciliação exige revisor autorizado, conta elegível, valor/moeda/referência e confirmação bancária. Webhook valida assinatura, finalidade, timestamp, replay e idempotência. Taxas precisam de decisão comercial formal.

## 6. Logística

Criar carga; validar motorista/veículo; persistir origem/destino; obter consentimento; ativar tracking apenas na janela autorizada; registar recolha/trânsito/chegada/prova; permitir confirmação ou disputa; finalizar e libertar apenas alocações elegíveis. GPS tem acesso limitado e retenção definida. Não usar linha reta como ETA rodoviária.

## 7. Agentes e comissões

Referência única e auditável. Comissão elegível apenas após evento comercial confirmado. Percentuais, taxas e estornos precisam de decisão versionada. Agente não consulta dados privados de outros agentes.

## 8. Mensagens e notificações

Persistir evento comercial antes de enviar email/push. Outbox e chave idempotente evitam duplicados. Falha de email não reverte venda. Registar provider ID, tentativas, estado, timestamps e erro sanitizado.

## 9. Máquina de estados

Para produto, cotação, encomenda, pagamento, carga e entrega documentar transições válidas, ator, pré-condições, efeitos atómicos, eventos, idempotency key, compensação, expiração e testes de concorrência. Não permitir mudança privilegiada via update genérico do cliente.

## 10. Gaps

O README operacional do repositório contém bloqueios históricos de checkout e pagamentos. Revalidar estado atual antes de declarar checkout, pagamentos, payouts ou escrow concluídos. Este documento não abre gates nem altera comportamento.
