# Política KYC/AML e controlo de transferências P2P — AgriLink

**Estado:** RASCUNHO INTERNO — não aprovado, não vigente e não autorização para movimentar dinheiro.
**Âmbito proposto:** Angola, AOA, transferência bancária directa do comprador para o beneficiário P2P.
**Proprietário proposto:** Compliance. **Aprovação pendente:** assessoria jurídica angolana, Compliance e órgão de administração competente.
**Revisão:** obrigatória antes do piloto e sempre que mudar a lei, o produto,
o banco, o canal ou o perfil de risco.

> Este documento é uma especificação de controlos para revisão profissional,
> não um parecer jurídico, licença, certificação ISO, garantia de recuperação
> de fundos ou autorização de actividade financeira. Nenhuma operação real
> deve ser activada com base apenas neste rascunho.
>
> **Limite de aplicabilidade:** este rascunho cobre o modelo anterior de
> transferência directa comprador→beneficiário. Não aprova nem descreve a
> carteira pré-financiada/custódia agora pretendida; essa actividade exige
> análise jurídica, política e controlos próprios antes de qualquer piloto.

## 1. Modelo e compromisso da AgriLink

No âmbito inicial, o comprador transfere directamente para uma conta bancária
em nome do beneficiário aprovado. A AgriLink:

- identifica e revê participantes e beneficiários efectivos conforme a matriz
  aprovada;
- valida, por fonte independente e evidência auditável, que as coordenadas
  bancárias submetidas pertencem ao beneficiário aprovado;
- só apresenta as coordenadas verificadas ao comprador da operação atribuída;
- monitoriza a operação na plataforma, mantém o registo de eventos, trata
  alertas e reclamações e reconcilia a confirmação de crédito por evidência
  bancária independente antes de marcar a operação como paga;
- corrige, investiga e comunica incidentes dentro das suas responsabilidades
  legais e contratuais.

Esta responsabilidade operacional não significa que a AgriLink recebe,
custodia, bloqueia ou devolve o dinheiro. Após uma transferência directa, a
AgriLink não consegue congelar fundos na conta do beneficiário, reverter uma
transferência nem garantir reembolso. Só o banco e as autoridades competentes
podem adoptar medidas sobre fundos na conta. A interface e os contratos não
podem chamar a este modelo “escrow”, “custódia AgriLink”, “pagamento garantido”
ou “dinheiro protegido”.

“Conta verificada pela AgriLink” deve significar apenas que a titularidade foi
confirmada por um método aprovado, numa data registada, e que a conta não foi
posteriormente alterada sem nova verificação. Não é uma garantia sobre a
solvência do titular, a disponibilidade futura da conta ou a execução bancária.

## 2. Base regulatória e padrões de referência

Compliance e assessoria jurídica devem confirmar o texto integral em vigor,
disposições transitórias, regulamentação sectorial e se o modelo da AgriLink a
torna uma entidade obrigada, prestador de serviços de pagamento, agente ou
outro intermediário sujeito a autorização, registo, reporte ou supervisão.
Não presumir que a transferência directa elimina essas obrigações.

Fontes oficiais identificadas para análise:

- A UIF publica a [Lei n.º 8/26, de 19 de Agosto, que altera a Lei n.º 5/20
  (BC/FT/FP)](https://gest.uif.ao/upload_media/upload/noticias/Lei_8_26_19_Agosto_InLawAngola.pdf).
- A UIF publica a [Lei n.º 7/26, de 19 de Agosto, sobre o Regime Jurídico do
  Beneficiário Efectivo](https://gest.uif.ao/upload_media/upload/noticias/Lei_7_26_19_Agosto_InLawAngola.pdf).
- A [UIF de Angola](https://www.uif.ao/) noticiou em 6 de Novembro de 2026 a
  manutenção de Angola sob monitorização reforçada do GAFI e destacou a
  supervisão baseada no risco, transparência do beneficiário efectivo e
  sanções financeiras direccionadas. A notícia também esclarece que a decisão
  não criou, por si, novas exigências legais.
- O [Banco Nacional de Angola](https://www.bna.ao/#/legislacao) é a fonte a
  consultar para a legislação, avisos e instruções aplicáveis a pagamentos,
  bancos, prestadores e canais propostos. A lista exacta aplicável ao modelo
  deve ser confirmada por assessoria jurídica antes do piloto.
- As [Recomendações do GAFI/FATF](https://www.fatf-gafi.org/en/publications/Fatfrecommendations/Fatf-recommendations.html)
  servem de referência de risco e controlo, sujeitas à implementação na lei
  angolana e à avaliação de aplicabilidade.
- Referenciais de gestão, não leis nem certificações automáticas: ISO 31000
  (risco), ISO 37301 (compliance), ISO/IEC 27001 (segurança da informação),
  ISO/IEC 27701 (privacidade) e ISO 22301 (continuidade). ISO 20022 só se
  aplica à troca de mensagens quando o banco/PSP e o rail suportarem esse
  formato; não é uma regra KYC nem prova de liquidação. PCI DSS só entra no
  âmbito se forem aceites cartões ou dados de cartão.

Para a expansão internacional, a equipa deve produzir uma matriz por país
antes de aceitar pagamentos transfronteiriços: licenciamento, AML/KYC,
sanções, transferências e dados pessoais, moeda/FX, reporte, regras do banco
correspondente, chargebacks e protecção do consumidor. **Pagamentos
transfronteiriços ficam fora do piloto.**

## 3. Princípios obrigatórios

1. **Risk-based, sem atalhos:** diligência proporcional ao risco, com critérios
   aprovados e documentados; valor ou volume isolado não substitui KYC.
2. **Identificação antes de transaccionar:** nenhum participante não verificado
   pode criar ou aceitar uma operação real.
3. **Beneficiário efectivo:** para entidades, identificar e verificar a pessoa
   singular que, em última instância, detém ou controla a entidade, segundo a
   definição e os limiares da lei aplicável. Registar a cadeia de propriedade,
   fonte e data da consulta.
4. **Titularidade bancária:** a conta tem de estar em nome do participante
   aprovado. Contas de terceiros, contas partilhadas sem justificação aprovada,
   contas de mula ou divergências de nome ficam bloqueadas.
5. **Segregação de funções:** quem recolhe ou altera dados não aprova a própria
   verificação; quem participa na operação não reconcilia o próprio pagamento.
6. **Sem aprovação por silêncio:** indisponibilidade de screening, banco,
   serviço de identidade, fila de revisão ou evidência deixa a operação em
   estado `held`/pendente; nunca resulta em aprovação automática.
7. **Minimização e confidencialidade:** recolher apenas dados necessários,
   limitar acesso e retenção e não revelar ao cliente uma comunicação de
   operação suspeita quando isso for proibido.
8. **Rastreabilidade verificável:** conservar uma cadeia de evidências
   referenciada por IDs estáveis; logs da aplicação não são, por si, prova
   bancária nem razão contabilística.

## 4. Diligência de clientes e beneficiários

### 4.1 Pessoas singulares

Antes de habilitar o perfil financeiro, obter e verificar por fonte independente
o nome legal, data de nascimento, nacionalidade, identificador e validade do
documento, endereço quando exigido, contacto e coerência com o perfil de
utilização. Registar o método, a fonte, resultado, revisor e instante da
verificação. Fotografias ou declarações do próprio, isoladamente, não provam
autenticidade nem titularidade bancária.

Para operadores P2P, o âmbito proposto é limitado a pessoas singulares: validar
imagem do documento de identidade e fotografia/selfie com verificação de
presença e correspondência facial por fornecedor KYC contratado e aprovado.
O beneficiário fornece a imagem do BI uma única vez durante a verificação
inicial do perfil; não se solicita novamente em cada operação. Uma nova
submissão só poderá ser exigida por expiração/invalidação do documento,
alteração material de identidade ou obrigação legal, com motivo registado.
O BI confirma identidade, mas não prova por si só que uma conta bancária
pertence ao beneficiário.
Não recolher nem guardar imagens de documentos ou rostos directamente na
aplicação até Jurídico/Privacidade aprovarem base legal, informação e
consentimento, fornecedor, encriptação, acesso, localização, retenção,
eliminação e resposta a incidentes. O backend actual só regista uma referência
do processo de verificação; não executa esta validação.

### 4.2 Pessoas colectivas

Verificar existência e situação da entidade em registo oficial, representantes
com poderes, actividade e endereço, estrutura de propriedade e beneficiários
efectivos. Se a propriedade ou controlo não puder ser razoavelmente
estabelecido, suspender a activação e encaminhar para Compliance. Revalidar
quando houver alteração material, vencimento de documento ou sinal de risco.

### 4.3 PEP, sanções e risco elevado

Antes da aprovação e durante a relação, fazer screening de participantes,
beneficiários efectivos, representantes e beneficiários bancários contra listas
de sanções financeiras direccionadas aplicáveis e fontes PEP aprovadas.
Documentar falsos positivos e resolução por revisor. PEP não implica rejeição
automática: exige diligência reforçada, origem de fundos/património quando
apropriado, aprovação sénior e monitorização intensificada, nos termos legais.

Correspondências plausíveis com sanções, identidade não resolvida, documento
suspeito, titularidade bancária divergente, actividade incompatível, tentativa
de contornar limites ou indisponibilidade de fonte crítica geram suspensão
imediata, caso de Compliance e proibição de completar/reconciliar até decisão.
Bloqueio ou congelamento de fundos só pode ser afirmado quando a AgriLink ou o
seu prestador tiver poder e obrigação legal para o executar; neste modelo
directo, a AgriLink apenas bloqueia a operação dentro da plataforma e escala
ao banco/autoridade conforme procedimento aprovado.

### 4.4 Verificação de coordenadas bancárias

O padrão de prova deve ser aprovado com o banco e Compliance. Preferência:
confirmação por API/serviço bancário autorizado ou confirmação escrita obtida
por contacto bancário independente, com consentimento e registo do operador.
Se for aceite extracto/comprovativo, verificar autenticidade, titular, conta,
data e origem por segundo canal; mascarar a conta nos ecrãs e evidências
operacionais. O nome da candidatura deve coincidir com o titular bancário,
admitindo apenas variações documentadas e aprovadas. Mudança de conta, titular,
canal, moeda ou propriedade invalida a verificação anterior e desactiva a
conta até nova revisão.

No piloto P2P proposto, a conta de recebimento deve pertencer exclusivamente ao
operador individual aprovado e corresponder ao nome legal verificado; contas de
terceiros ou conjuntas não são aceites sem decisão jurídica/Compliance
específica. Antes de pagar, o comprador deve comparar o nome do beneficiário
verificado com o titular apresentado. Divergência bloqueia o envio e abre uma
disputa para revisão AgriLink; não se presume que a igualdade textual, por si
só, prove propriedade bancária.

## 5. Risco, limites e monitorização

N1/N2/N3 actualmente existentes no código são limites técnicos previamente
solicitados, **não uma matriz KYC/AML aprovada**, não graus de risco e não
prova de que tais montantes são permitidos pelo banco ou adequados para o
piloto. Compliance, jurídico e o banco devem aprovar os limites por operação,
dia, mês, simultaneidade e cliente antes de os activar. O limite efectivo é o
menor entre o permitido por lei/contrato, o aprovado pelo risco e o limite
técnico configurado.

O motor de risco deve avaliar, no mínimo:

- identidade, conta, dispositivo, localização e alterações recentes;
- valor, frequência, velocidade, tentativas falhadas e operações relacionadas;
- divisão de montantes para evitar limites, múltiplos pagadores para uma conta,
  conta partilhada e concentração de recebimentos;
- discrepância entre comprador, titular da conta de origem (quando verificável),
  beneficiário, titular da conta de destino, produto e finalidade;
- actividade fora do histórico, reclamações, estornos/devoluções, disputa ou
  padrão de fraude conhecido;
- listas de sanções/PEP e risco geográfico/canal, conforme política aprovada.

O resultado possível é `allow`, `review`, `hold` ou `reject`, sempre com
código de motivo, versão da regra, dados consultados e instante. Alterações de
regras exigem revisão, testes regressivos e aprovação; conservar a decisão
original para auditoria. Limites e scores não podem ser alterados por
beneficiários nem pelo operador que analisa o próprio caso.

## 6. Pipeline operacional e pontos de controlo

1. **Registo e consentimento:** apresentar finalidade, dados pedidos, fluxo
   directo, tarifas, prazos, riscos, reclamações e ausência de custódia ou
   garantia de recuperação pela AgriLink.
2. **KYC/KYB e screening:** verificar comprador e beneficiário segundo risco,
   beneficiário efectivo quando aplicável, PEP/sanções e elegibilidade.
   Falha, correspondência não resolvida ou fornecedor indisponível: `held`.
3. **Verificação bancária:** conta AOA em nome do beneficiário; validação
   independente, maker-checker e registo de evidência. Não mostrar coordenadas
   antes da atribuição da operação.
4. **Criação idempotente:** atribuir ID imutável, calcular total no servidor,
   aplicar limites e risco, guardar uma única intenção e expiração. Reenvios
   com a mesma chave não podem criar uma segunda cobrança/operação.
5. **Instruções ao comprador:** revelar apenas as coordenadas verificadas dessa
   operação, montante, referência exacta, validade e alerta para não transferir
   para conta diferente. Nunca solicitar PIN, OTP, senha, CVV ou códigos de
   autenticação.
6. **Transferência comunicada:** recibo do comprador muda para
   `reported/under_review`; não muda para paga. Contas, referências ou montantes
   divergentes seguem para fila de fraude.
7. **Confirmação independente:** reconciliador distinto do comprador,
   beneficiário e vendedor confirma no portal/extracto bancário autorizado o
   crédito efectivamente liquidado, conta destino, valor e referência. O registo
   é único/idempotente; discrepância, duplicação, reversão ou evidência
   incompleta mantém `held`.
8. **Conclusão e pós-monitorização:** só após a reconciliação autorizada a
   plataforma actualiza o estado de pagamento; a entrega, disputas e
   reclamações seguem as suas próprias condições. Reversões posteriores abrem
   incidente e não apagam o histórico.
9. **Alerta AML:** colaborador encaminha suspeita ao responsável de Compliance.
   Este decide e efectua reporte à UIF pelas vias e prazos legalmente aplicáveis,
   sem tipping-off. A app não deve expor ao utilizador a existência/conteúdo de
   eventual reporte.

**Hold neste modelo:** impede a AgriLink de considerar a operação paga, avançar
etapas dependentes ou apresentar sucesso; avisa o comprador para não transferir
se ainda não o fez e encaminha a equipa para investigação. Não é bloqueio
bancário nem promessa de imobilização do dinheiro já enviado.

## 7. Registo, reconciliação e prova

Cada operação deve ligar, sem alteração destrutiva:

`user/KYC case → order ID → payment intent/idempotency key → beneficiário e
versão da conta verificada → decisão de risco/regra → referência bancária →
registo/linha de extracto confirmado → revisor/evidência → eventos de entrega,
disputa e encerramento`.

Guardar valor e moeda, timestamps UTC e origem temporal, estados anterior/novo,
actor e função, fonte e identificador de evidência, resultado de screening,
referência bancária, montante creditado e resultado da reconciliação. Usar
controle de acesso, trilho append-only ou mecanismo equivalente com detecção de
alteração, backups e teste de restauração. Não guardar credenciais bancárias ou
segredos de autenticação.

Para transferência directa, este é um **registo de atribuição e controlo da
plataforma**, não um ledger de dinheiro sob custódia da AgriLink. A prova de
crédito do lado do beneficiário não prova, por si, a identidade do ordenante,
origem lícita dos fundos ou débito final do comprador. Sem interface bancária
autorizada ou evidência bancária independentemente validável, o nível de
rastreabilidade não é suficiente para declarar o fluxo integralmente rastreado.
Não usar blockchain ou logs da aplicação como substituto dessa evidência.

Reconciliação diária deve comparar operações com extracto/fonte bancária
disponível, detectar crédito duplicado, valor parcial/excedente, referência
desconhecida, operação sem match e discrepância de status. Excepções ficam em
suspense operacional e têm proprietário, prazo, investigação e resolução
registados. Prazos legais de retenção e eliminação devem ser fixados por
assessoria jurídica/Compliance; não inventar um prazo no código.

## 8. Funções, incidentes e continuidade

- **Operações:** suporte, filas e evidência; não aprova o próprio caso.
- **Compliance:** matriz de risco, PEP/sanções, casos, decisões, reporte e
  formação.
- **Finanças/Reconciliador:** confirma crédito por fonte autorizada; sem
  poderes para aprovar KYC próprio ou editar evidência.
- **Segurança/Engenharia:** controlo de acesso, alertas, logs, backups,
  resposta técnica e restauração.
- **Jurídico:** determina enquadramento, licenças, contratos, retenção,
  comunicação a autoridades e conteúdo ao consumidor.
- **Administração:** aprova apetite de risco, política, recursos e piloto.

Incidente de fraude, fuga de dados, acesso indevido, sanção, pagamento
duplicado, reconciliação errada, indisponibilidade ou alteração indevida de
conta exige preservar evidências, limitar novas operações, notificar os
responsáveis internos e seguir os prazos externos aplicáveis. A recuperação
deve ser testada com exercícios, não presumida. Em falha de dependência crítica
ou estado desconhecido, não confirmar sucesso nem fazer retry não idempotente.

## 9. Lacunas identificadas na implementação actual

O fluxo local actual contempla gate desligado, transferência AOA, revisão
administrativa de contas, instruções limitadas à operação e reconciliação
manual de montante/referência/evidência. Uma migration local adicional
especifica um registo de rastreabilidade que captura origem **declarada** pelo
comprador e snapshot do destino verificado, e liga a reconciliação bancária ao
mesmo commit da conclusão. Essa migration ainda não foi validada em base de
teste nem aplicada; o frontend e a migration têm de ser implantados em conjunto.
Mesmo depois disso, esta camada não prova a origem bancária: sem feed/API
autorizada, nome e últimos quatro caracteres da conta de origem são declarações
do comprador, não confirmação do banco. A política completa ainda exige:

- decisão jurídica sobre estatuto/licença e responsabilidade da AgriLink;
- recolha/verificação de evidência KYC/KYB e beneficiário efectivo conforme a
  Lei n.º 8/26 e a Lei n.º 7/26;
- integração/fornecedor aprovado para screening PEP e sanções, gestão de
  falsos positivos e versão de listas;
- serviço de regras de risco e fila `hold/review` com reason codes e dupla
  aprovação;
- verificação independente da titularidade e origem por canal bancário
  autorizado, importação segura de extracto/feed e reconciliação de reversões;
- controlo append-only e detecção de adulteração para eventos/evidências, mais
  retenção aprovada, acesso mínimo e exportação de auditoria;
- idempotência e testes de concorrência para cada etapa financeira e
  recuperação/compensação de falhas distribuídas;
- processo formal de reclamação, incidentes, reporte UIF, retenção e
  continuidade, aprovado e exercitado.

Enquanto qualquer controlo obrigatório estiver ausente, indisponível ou sem
evidência, o comportamento é **fail closed**: não aceitar nova operação real,
não declarar o dinheiro recebido e não avançar etapas dependentes. A migration
P2P local permanece por validar num PostgreSQL/Supabase de teste e não deve ser
tratada como aplicada ou pronta para produção.

## 10. Condições para aprovação e piloto

1. Assessoria jurídica entrega parecer datado sobre as leis e regulamentação
   angolana em vigor, actividade da AgriLink, licenças, responsabilidade,
   contrato bancário, privacidade e reporte.
2. Compliance aprova a matriz de risco/KYC, evidências aceitáveis, limites,
   critérios PEP/sanções, escalonamento, STR, retenção e recurso.
3. Banco confirma por escrito o modelo de transferência directa, titularidade,
   prova de crédito, tratamento de fraude e reversões. Se a AgriLink vier a
   receber, controlar ou disponibilizar fundos, parar e reavaliar o modelo e
   licenciamento antes de qualquer código de custódia.
4. Existe verificação bancária independente reproduzível; coordenadas não são
   aceites só por mensagem, recibo do pagador ou referência escrita por um
   operador.
5. A política recebe assinaturas de Compliance, Jurídico, Segurança, Finanças e
   Administração; o identificador aprovado é distinto deste rascunho.
6. Migration e ledger são reconciliados, aplicados primeiro em staging
   representativo e aprovados em testes de autorização, concorrência,
   duplicação, retries, indisponibilidade, falsos positivos, reconciliação e
   recuperação.
7. Piloto limitado a utilizadores/contas validados, limites conservadores
   assinados e monitorização diária; expansão apenas após avaliação formal.

**Gate actual:** manter `enabled=false`. A presença de uma referência textual à
política não prova aprovação jurídica, bancária ou de Compliance.

## Registo de revisão

| Papel | Nome/entidade | Decisão | Data | Referência |
|---|---|---|---|---|
| Jurídico Angola | Pendente | Pendente | — | — |
| Compliance | Pendente | Pendente | — | — |
| Segurança/Privacidade | Pendente | Pendente | — | — |
| Finanças/Reconciliação | Pendente | Pendente | — | — |
| Administração | Pendente | Pendente | — | — |
