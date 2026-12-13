# Revisão Web — unidade comercial e paginação de fretes

Data: 2026-12-13  
Branch: `audit/marketplace-lifecycle-20261213`  
PR: #130

## 1. Unidade comercial imutável na pré-compra

### Problema
A área do fornecedor obtinha a unidade a partir do registo actual de `products.sale_unit`. Uma alteração posterior do anúncio podia, por isso, mudar a forma como uma compra histórica era apresentada. O comprador também via uma designação genérica ("unidades de venda"), sem preservar a unidade acordada.

### Correcção
- Adicionada a coluna nullable `pre_orders.product_unit_snapshot`.
- A RPC `create_marketplace_pre_order(uuid,numeric,text,double precision,double precision,uuid)` passa a copiar `products.sale_unit` para a pré-compra dentro da mesma transacção que cria o pedido.\n- Um trigger impede alterações posteriores ao snapshot, mesmo por operações administrativas que tentem actualizar essa coluna.
- O caminho idempotente devolve a pré-compra já existente sem reescrever o snapshot.
- O checkout agrupado continua a criar cada linha através da RPC de pré-compra; cada linha recebe o snapshot individual do produto.
- A área do fornecedor e a área "Minhas compras" passam a ler a unidade guardada na pré-compra, nunca a unidade actual do anúncio.
- Tipos Supabase actualizados.
- Criado teste de contrato SQL para confirmar coluna, fonte do snapshot e privilégios da RPC; incluído no clean replay.

### Registos históricos
Não foi feito backfill a partir de `products.sale_unit`: isso inventaria a unidade original de pedidos antigos e poderia reescrever o significado comercial do histórico. Para registos anteriores sem snapshot, a interface apresenta explicitamente "Unidade não registada". Só novas pré-compras (após aplicação aprovada da migration) terão a unidade preservada de forma verificável.

## 2. Paginação do painel administrativo de fretes

### Problema
A consulta terminava em `limit(250)`. Registos anteriores ao conjunto mais recente não podiam ser consultados, mesmo que existissem.

### Correcção
- Removido o limite fixo de 250.
- Consulta server-side com `range()`, páginas de 50 registos e contagem exacta.
- Filtro de estado aplicado no servidor.
- Pesquisa aplicada no servidor aos campos de produto/origem/destino e aos IDs de motorista, fornecedor, comprador e veículo encontrados por nome/matrícula.
- As consultas relacionadas (pessoas, veículos, eventos, GPS, pré-compras, liquidações e evidências) são limitadas aos IDs da página actual.
- Indicadores do topo passam a usar contagens globais, não apenas os registos visíveis na página.
- Controlos "Anterior"/"Seguinte", indicação do intervalo e total de resultados.
- A página é reposta quando os filtros mudam e recuada para a última página válida se os registos forem removidos.

## 3. Validação e limites

- O teste SQL de contrato é executado depois do replay integral das migrations numa base local vazia.
- A CI e o clean replay do novo HEAD ainda têm de terminar com sucesso antes de considerar estas alterações aprovadas.
- O teste de contrato confirma a estrutura e os privilégios, mas não substitui um teste runtime com perfis autenticados a criar pré-compras nem browser E2E.
- A pesquisa por código de carga aceita o ID completo; a pesquisa por motorista/fornecedor/comprador usa nome e a pesquisa por veículo usa matrícula.
- A paginação é server-side; o total e os indicadores não dependem da página aberta.
- Continua pendente a validação visual e funcional em Preview do SHA exacto, incluindo ecrãs móveis, tablet e desktop.

## 4. Segurança e produção

- Migration apenas adicionada ao repositório; não foi aplicada ao Supabase remoto.
- Nenhum dado de comprador, fornecedor, pré-compra, frete ou pagamento foi alterado.
- Não houve deploy, merge ou alteração de estados financeiros/logísticos.
- A aprovação destes dois pontos não certifica o fluxo E2E de pagamentos e entregas.
