# Arquitetura de pagamentos enterprise — AgriLink

## Estado
Não há PSP activo. O primeiro fluxo manual P2P está limitado a transferência
bancária em AOA; não é um adapter PSP nem confirma crédito automaticamente.
USD/EUR, carteiras móveis e pagamentos automáticos permanecem indisponíveis.

## Domínio financeiro
```text
Comprador
   ↓
Pré-compra aceite
   ↓
Checkout Summary (servidor)
   ↓
Payment Intent
   ↓
Provider Adapter
   ├── checkout
   ├── webhook verification
   ├── status/reconciliation
   └── refund
   ↓
PSP
   ↓
Webhook verificado
   ↓
Payment Webhook Event (idempotente)
   ↓
Payment Intent = succeeded
   ↓
Pré-compra = paid
   ↓
Pedido / Frete liberado
   ↓
Entrega
   ↓
Allocations / Settlement / Ledger
```

## Separação obrigatória
- `payment_intents`: intenção comercial de pagamento.
- `payment_attempts`: tentativas individuais contra o PSP.
- `payment_webhook_events`: inbox de eventos externos, com deduplicação.
- `payment_allocations`: distribuição financeira entre participantes.
- `payment_refunds`: reembolsos.
- `transactions`: ledger interno.
- `wallets`: saldo interno; não deve ser requisito para comprar no marketplace.
- `payment_providers`: catálogo/configuração operacional do PSP.

## Idempotência
Todo pedido de criação de pagamento e reembolso recebe uma chave única. Webhooks usam `provider_id + provider_event_id` como identidade externa e verificam hash do payload.

PSPs podem reenviar webhooks e eventos podem chegar fora de ordem. Por isso o estado final deve ser determinado no backend e nunca pelo retorno da página de checkout. Esta abordagem segue as boas práticas actuais de processamento idempotente de webhooks e retries de PSPs.

## Segurança
- Segredos ficam exclusivamente em secrets/env do runtime.
- Frontend nunca recebe service role nem credenciais do PSP.
- Webhook deve verificar assinatura/autenticidade antes da persistência financeira.
- Valor e moeda recebidos do PSP são comparados com o Payment Intent.
- Nenhum endpoint público pode marcar uma pré-compra como paga.
- Nenhum modo mock/simulador deve estar activo em produção.

## Modelo de recebimento para compras e frete

O fluxo previsto para o comprador pagar uma pré-compra com frete aceite é uma
transferência em AOA para uma conta de recebimento AgriLink configurada como
destinatário autorizado. Isto é distinto do matching P2P directo comprador →
beneficiário descrito abaixo. As duas modalidades não podem partilhar rótulos
nem ser apresentadas como se os fundos tivessem o mesmo destino.

1. O checkout só fica disponível com pré-compra aceite, cotação de frete
   aprovada pelas partes, valor total calculado no servidor e destinatário de
   recebimento activo, verificado e dentro do limite.
2. O administrador regista a conta pelo catálogo financeiro. Uma conta nova
   começa inactiva; titularidade e autorização para uso empresarial devem ser
   verificadas por evidência independente. Contas pessoais de directores não
   se tornam contas AgriLink por causa do cargo e não devem ser publicadas como
   destino empresarial sem autorização documentada.
3. O checkout cria uma intenção idempotente e guarda snapshot imutável do
   destinatário e das condições financeiras. O comprador recebe apenas os
   dados desse destinatário e comunica a referência depois de iniciar a
   transferência. Essa comunicação permanece pendente; comprovativo, referência
   ou prazo não confirmam crédito.
4. Um revisor autorizado que não seja o pagador confirma no banco/extracto
   independente o crédito efectivo, a conta de destino, referência, valor,
   moeda e data. Divergência, ausência de crédito ou evidência insuficiente
   mantém a intenção pendente/em revisão e não marca a compra como paga.
5. A RPC de reconciliação regista a evidência, confirma a intenção e actualiza
   o estado da pré-compra na mesma transacção. Só então os processos posteriores
   de entrega/liquidação podem avançar, respeitando as condições de entrega e
   o acordo comercial aprovado.
6. O comprador pode descarregar um comprovativo AgriLink apenas depois do
   estado `succeeded` e da reconciliação bancária correspondente. O documento
   contém as referências da transferência e do crédito, montante, datas,
   destinatário e hash de validação; a conta aparece mascarada. Não é um
   comprovativo bancário ou fiscal. O endpoint valida a identidade do comprador
   e não gera comprovativos de pagamento para intents pendentes ou não
   conciliadas.

O painel financeiro restrito a `manage_payments` centraliza atalhos para
destinatários AgriLink, reconciliação e operações P2P, além de listar
candidaturas, destinos bancários pendentes e o estado dos beneficiários.
Suspensão, banimento e reintegração passam por RPCs autorizadas, exigem motivo
e acrescentam eventos de auditoria imutáveis. Banimento não é um estado da
tabela operacional de beneficiários: mantém o registo financeiro como suspenso
e guarda o estado de banido na tabela de controlo, impedindo reactivação por
outras rotinas. A aprovação continua condicionada ao gate P2P e às verificações
documentais e legais aplicáveis.

Na gestão de utilizadores, a acção “Iniciar candidatura de beneficiário P2P”
cria apenas uma candidatura pendente com os dados actuais do perfil e regista
o administrador que a iniciou. Não altera o tipo de utilizador nem cria um
beneficiário activo. O próprio utilizador tem de confirmar/corrigir os dados e
consentir; depois, a equipa financeira continua responsável pela verificação
independente e aprovação. O gate de pagamentos permanece fechado até existir
aprovação operacional e jurídica.

Se não existir destinatário elegível, o checkout deve falhar fechado e não
mostrar coordenadas. Não inserir identificadores bancários fornecidos em chat,
nem activar contas sem verificação independente. Este fluxo manual não é uma
integração instantânea BAI/BFA, não prova a origem do débito, não constitui por
si só escrow e não substitui a validação jurídica da recepção e utilização dos
fundos. O procedimento de reembolsos, disputas e levantamento precisa de
aprovação operacional e jurídica antes de produção.

## Transferência bancária P2P manual
- Esta é uma modalidade separada do recebimento AgriLink no checkout. O
  comprador pagaria directamente para a conta do beneficiário P2P que aceitou
  a operação. A
  AgriLink não deve descrever isto como escrow, custódia, liquidação automática
  ou garantia de recuperação. A transferência directa não permite à AgriLink
  congelar fundos na conta bancária do beneficiário.
- Só contas AOA submetidas por beneficiários activos e verificadas por um
  revisor de pagamentos independente podem entrar no matching.
- A referência/comprovativo enviado pelo comprador e a confirmação do
  beneficiário não constituem prova de crédito. A reconciliação exige evidência
  bancária independente, revisão segregada e registo do montante exacto antes
  de concluir a operação. O fluxo actual é manual e não tem feed/API bancária.
- O comprador pode comunicar o envio e anexar um PDF ou imagem num bucket
  privado, limitado a 10 MB e acessível por ligações temporárias apenas aos
  participantes e à equipa financeira autorizada. O beneficiário pode consultar
  esse ficheiro e confirmar que encontrou o valor na sua conta bancária. Esta
  confirmação fica auditada e encaminha a operação para revisão, mas não marca
  a pré-compra como paga nem substitui a reconciliação independente. A conta
  P2P continua a ser uma conta do beneficiário, não uma conta de custódia da
  AgriLink.
- A fila de reconciliação P2P fica no painel financeiro administrativo. Só
  apresenta operações com comprovativo submetido, confirmação do beneficiário
  e sem disputa aberta. O operador consulta o comprovativo privado e regista
  referência, montante, data e evidência bancária independente. Uma protecção
  na base de dados impede que qualquer outro caminho administrativo conclua a
  operação sem essas confirmações e evidências; só então a pré-compra é marcada
  como paga.
- A migration local de rastreabilidade regista banco de origem, últimos quatro
  caracteres da conta pagadora, titular declarado, referência e data/hora
  indicada pelo comprador; estes dados ficam explicitamente como **declarados**,
  não como origem bancária verificada. Regista também um snapshot do destino
  atribuído e verificado. A reconciliação grava referência/evidência do crédito
  no mesmo commit que conclui a operação. Não recolhemos a conta de origem
  completa nem provamos quem ordenou o débito.
- Coordenadas bancárias são apresentadas ao comprador apenas para a operação
  atribuída. Nunca recolher PIN, palavra-passe, CVV ou códigos de autenticação.
- A operação manual tem prazo de 24 horas. Transferências após a expiração não
  devem ser tratadas como pagamento da operação sem investigação e reconciliação
  explícitas.
- Os valores N1/N2/N3 no código são limites técnicos provisórios, não níveis
  KYC/AML nem limites aprovados para um piloto. Permanecem indisponíveis até
  validação jurídica, bancária e de Compliance. Os valores configurados são:
  N1 até 1.000.000 AOA/operação,
  10.000.000 AOA/dia, 10 operações/dia e 15/mês; N2 até 5.000.000
  AOA/operação, 100.000.000 AOA/dia, 35 operações/dia e 35/mês; N3 até
  60.000.000.000 AOA/operação, 90.000.000.000 AOA/dia e 30.000 operações/dia
  e/mês. O máximo de operações simultâneas é 3. As contagens incluem operações
  já atribuídas, mesmo que depois expirem ou sejam canceladas.
- O gate de transferências reais inicia desligado. Uma migration local bloqueia
  tecnicamente a activação do fluxo manual P2P: o RPC rejeita pedidos para
  ligar o gate e uma constraint impede `enabled = true`. Esta migration ainda
  não foi validada nem aplicada; até isso acontecer, a função anterior pode
  continuar a aceitar uma referência textual de política, que não prova
  aprovação. O rascunho KYC/AML P2P não está aprovado nem autoriza operações
  reais. Não armazenar documentos de identidade sem aprovação de
  privacidade/retenção.
- A migration de rastreabilidade ainda não foi validada num PostgreSQL/Supabase
  de teste nem aplicada. O painel só poderá apresentar estes dados depois da
  migration e da versão frontend correspondente serem implantadas em conjunto.
- Uma carteira pré-financiada ou saldo sob custódia não faz parte do modelo de
  recebimento descrito acima e não está implementada. Sem autorização
  confirmada, parceiro bancário/PSP e conta salvaguardada, não criar saldo com
  comprovativo ou confirmação manual do beneficiário. O rascunho KYC/AML P2P
  não aprova custódia. Angola/AOA é o primeiro âmbito indicado; os restantes
  países e moedas não foram definidos e ficam fora de qualquer implementação.
- O fluxo de checkout descrito em “Modelo de recebimento para compras e frete”
  já tem componentes locais para destinatário autorizado, intenção idempotente
  e reconciliação administrativa, mas os novos ficheiros locais de migration
  não estão reconciliados com o ledger de produção. Nenhuma conta BAI/BFA
  fornecida na conversa foi registada, validada ou activada.
- A activação em produção exige conta/titular verificados fora da aplicação,
  processo de reconciliação aprovado, migração aplicada e teste controlado. A
  mera existência de um IBAN não satisfaz estes requisitos.

## Ambientes
### Development
Provider desligado ou sandbox local. Sem dinheiro real.

### Test
PSP sandbox. Webhooks de teste. Testes automatizados.

### Staging
Configuração semelhante à produção, mas com contas e credenciais sandbox.

### Production
Somente PSP contratado, credenciais live, webhook HTTPS, observabilidade, reconciliação e aprovação operacional.

## Quando o PSP for escolhido
Implementar somente o adapter correspondente. A lógica de checkout, pedidos, frete, tracking e entrega permanece inalterada.

## Critério de produção
Não basta o checkout abrir. Para considerar pagamentos enterprise funcionais é necessário provar:
1. criação idempotente;
2. pagamento pendente;
3. sucesso via webhook verificado;
4. falha/cancelamento;
5. timeout/retry;
6. webhook duplicado;
7. webhook fora de ordem;
8. divergência de valor/moeda;
9. refund total/parcial;
10. reconciliação PSP ↔ AgriLink;
11. auditoria;
12. liberação do frete somente após pagamento confirmado.