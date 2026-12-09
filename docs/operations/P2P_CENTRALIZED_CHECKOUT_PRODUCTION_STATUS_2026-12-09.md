# AgriLink — P2P centralizado: estado de produção

**Data:** 9 de Dezembro de 2026  
**Projecto Supabase:** oqcrfqtlfqwrxxmsjpaf  
**Repositório:** TheRuralTeam/agrilinks

## Modelo funcional definido

O checkout P2P da AgriLink utiliza uma única cobrança do comprador para um destinatário institucional autorizado. O snapshot financeiro imutável calcula três parcelas: valor líquido do fornecedor, valor líquido do motorista e comissão total da AgriLink.

O comprador não transfere directamente para contas pessoais de fornecedores ou motoristas. O comprovativo do comprador regista uma referência declarada; não confirma crédito bancário. A confirmação financeira depende de reconciliação independente. As três alocações permanecem bloqueadas até existirem reconciliação bancária válida, evidência de entrega e confirmação de recepção, seguida da libertação administrativa com separação de funções.

## Alteração aplicada em produção em 2026-12-09

Migration 20261209004657_align_marketplace_checkout_with_verified_custody:
- actualiza get_marketplace_checkout_summary(uuid);
- o indicador payment_ready passa a verificar os mesmos requisitos institucionais usados por get_marketplace_payment_recipients(uuid) e create_authorized_recipient_payment_intent(uuid,uuid,uuid);
- exige destinatário activo, verificação bancária, modelo de custódia institucional ou parceiro autorizado, referência de autorização e verificação por segundo actor;
- impede que o frontend anuncie checkout disponível quando a lista de destinatários elegíveis está vazia.

A migration foi aplicada ao Supabase de produção e verificada por consulta read-only. O RPC continua executável por authenticated, não por anon.

## Estado observado na produção

| Verificação | Resultado |
|---|---:|
| Destinatários registados | 4 |
| Destinatários activos e verificados pelo banco | 2 |
| Destinatários elegíveis após gate institucional | 0 |
| Payment intents marketplace/P2P | 0 |
| Ordens P2P históricas | 0 |
| Reconciliações bancárias | 0 |
| Alocações | 0 |
| Termos financeiros configurados | 3 |

Os dois destinatários activos ainda têm custody_model = unverified; não têm titularidade institucional configurada nem revisão independente de custódia. O checkout permanece correctamente fechado.

## Segurança e compatibilidade

- create_p2p_order(uuid,text) continua sem EXECUTE para authenticated. Não reactivar: a implementação antiga fazia matching com beneficiários individuais e encaminhava o pagamento para as respectivas contas, incompatível com o modelo de cobrança única centralizada.
- O fluxo central usa create_authorized_recipient_payment_intent, snapshot financeiro, prova de transferência, reconciliação independente e admin_release_marketplace_allocations_after_delivery.
- Nenhum comprovativo, declaração do beneficiário ou estado comercial marca fundos como recebidos.
- Nenhum pagamento real, payout ou operação sintética foi criado durante esta alteração.

## O que falta para abrir checkout real

1. Concluir a conta/canal de cobrança em nome da AgriLink ou o acordo institucional aplicável, e recolher os dados verificáveis de titularidade e autorização.
2. Configurar o destinatário em /admindashboard/contas-agrilink e obter verificação independente por segundo actor.
3. Confirmar os termos comerciais/financeiros aprovados para as comissões.
4. Validar os documentos legais finais e publicar as versões aprovadas.
5. Integrar o canal bancário: webhook/API autenticado quando disponível, ou manter reconciliação manual com consulta independente do extracto bancário.
6. Executar E2E controlado com comprador, fornecedor, motorista e dois operadores financeiros distintos; validar duplicados, falhas, cancelamentos, reembolsos e libertação idempotente.
7. Confirmar o deploy Vercel no projecto correcto da equipa e executar smoke tests web.

**Estado de release:** backend centralizado preparado e com gates activos; checkout real ainda bloqueado por ausência de destinatário institucional elegível. Não certificar P2P/E2E como funcional em produção até concluir os passos acima.

## Representante de cobrança BAI — 2026-12-09

A administração confirmou que Feliciano Cassoma está formalmente autorizado a receber transferências BAI como representante de cobrança da AgriLink. O modelo de dados e o painel foram estendidos com `authorized_representative`, distinguindo:
- titular bancário efectivo: Feliciano Cassoma;
- entidade representada/principal: AgriLink - Comércio e Prestação de Serviços;
- referência documental de autorização: `008885642LA042`.

O registo BAI previamente verificado foi preparado em produção com estes dados. Continua **inactivo** e sem verificação de custódia, porque a autoria da configuração deve ser gravada por um administrador autenticado no painel e a revisão deve ser feita por um segundo administrador. A activação exige ainda o terceiro actor previsto pela política financeira. Não foi alterado o titular bancário nem criada qualquer confirmação fictícia de crédito.

O painel em `/admindashboard/contas-agrilink` agora disponibiliza o modelo “Conta de representante de cobrança autorizado da AgriLink”. O administrador responsável deve registar o enquadramento; outro administrador verifica a autorização; um terceiro activa a conta depois das verificações. Só depois o destino poderá tornar-se elegível para o checkout centralizado.
