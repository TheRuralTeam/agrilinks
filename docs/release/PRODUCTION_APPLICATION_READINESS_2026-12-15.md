# AgriLink — dossier de preparação para aplicação

**Data de verificação:** 15-12-2026  
**Repositório:** `TheRuralTeam/agrilinks`  
**Produção Supabase:** `oqcrfqtlfqwrxxmsjpaf`  
**Branch de referência:** `main`  
**Estado:** preparação técnica em curso; não autoriza publicação automática.

## 1. Estado confirmado

### Base de dados e marketplace
- A correcção `20261215100000_fix_marketplace_stock_payment_lifecycle.sql` foi aplicada em produção através da migration `fix_marketplace_stock_payment_lifecycle`.
- O contrato SQL `marketplace_bank_confirmed_stock_reservation_contract.test.sql` foi executado após a aplicação sem erro reportado.
- A mesma alteração foi integrada na `main` pela PR #134, commit `e01ed7090c9c0509a85a70fbae093e483dfa4ae4`.
- A migration ledger de produção inclui a versão `20261215020637`.
- Divergências históricas de stock anteriormente identificadas não foram corrigidas por estimativa. Não ajustar quantidades sem reconciliação documental de cada movimento.

### Chat E2EE — PR #129
- PR: https://github.com/TheRuralTeam/agrilinks/pull/129
- Branch: `feat/chat-e2ee-professional-upgrade`
- HEAD verificado: `f67b46fa43a5132e4e6a79269f43b0833df6c029`
- Estado: aberta, Draft, não mergeável; 107 commits à frente e 3 atrás da `main`.
- Os workflows associados ao HEAD consultado reportaram sucesso para CI, replay limpo de migrations e testes SQL de notificações. O status Vercel reportou falha por limite de builds/deployments da quota, não uma falha de compilação.
- A branch contém migrations de replies, apagar para mim e apagar para todos; testes SQL isolados; UI de previews e áudio; Edge Function `process-chat-attachment-deletions`; documentação E2EE/MLS.
- As migrations de chat **não estão aplicadas em produção**. A Edge Function de limpeza também **não consta da lista de funções activas em produção** no momento desta verificação.

## 2. Trabalho ainda necessário antes da aplicação

### A. Integrar a PR #129 sem perder alterações da main
1. Actualizar a branch a partir da `main` actual e resolver explicitamente os conflitos em `.github/workflows/ci.yml` e `src/integrations/supabase/types.ts`.
2. Rever os restantes 16 ficheiros alterados, com atenção a políticas RLS, triggers, funções `SECURITY DEFINER`, permissões e compatibilidade com as migrations recentes da main.
3. Executar novamente CI e replay integral de migrations sobre o HEAD reconciliado. Os resultados antigos da branch não substituem os resultados do HEAD novo.
4. Não fazer merge enquanto o replay, os testes SQL e a revisão de segurança não estiverem verdes.

### B. Validar o ciclo de eliminação de anexos
1. Testar com duas contas reais de QA e browsers/dispositivos separados: remetente, destinatário, utilizador não participante e sessões Realtime.
2. Confirmar que o tombstone revoga imediatamente a leitura dos anexos para ambos os participantes.
3. Testar a Edge Function contra Storage real de QA: remoção física, falha transitória, retry, lease expirada, idempotência e autorização por JWT.
4. Implementar e validar processamento independente agendado da fila. Actualmente, a documentação da PR indica que a limpeza pode depender da reabertura da conversa por um participante.
5. Definir retenção, observabilidade, alertas de jobs antigos e procedimento de recuperação. Não declarar a remoção física garantida enquanto o worker agendado não existir.

### C. Segurança criptográfica e grupos
1. Manter grupos E2EE desactivados. A avaliação OpenMLS é uma candidatura para protótipo, não uma aprovação de produção.
2. Obter revisão criptográfica independente, confirmar o estado dos findings de auditoria e fixar versões estáveis/provider suportado.
3. Testar WASM nos browsers suportados, armazenamento local cifrado, anti-rollback/fork, rotação e revogação de dispositivos, interoperabilidade e vectors RFC 9420.
4. Não migrar nem re-cifrar mensagens históricas nesta entrega.

### D. Verificação funcional de ponta a ponta
- Chat: envio/recepção E2EE entre duas contas, anexos cifrados, preview local, PDF isolado, áudio até 240 s, respostas, apagar para mim, apagar para todos, sincronização Realtime e recuperação de falhas.
- Marketplace: criar pedido, aceitação, reserva apenas após confirmação bancária independente, cancelamento, atribuição de transporte, recolha, trânsito, prova de entrega, confirmação do comprador, reconciliação e libertação idempotente das alocações.
- Notificações: envio real através de Supabase Push, confirmação de entrega e tratamento de falhas; a configuração VAPID/subscrição existente não prova por si só o ciclo completo.
- Pagamentos: testar apenas com operações bancárias reais autorizadas. Não fabricar comprovativos, créditos, referências bancárias, beneficiários ou alocações. A abertura da conta central e os dados bancários legais são dependências externas que não podem ser inventadas.
- Perfis e permissões: testar comprador, fornecedor, motorista, agente e administrador com contas distintas e validar isolamento RLS.

### E. Auditoria Supabase
A consulta de advisors de 15-12-2026 devolveu avisos de segurança relativos a funções `SECURITY DEFINER` expostas em `public`, incluindo funções administrativas e de confirmação de pagamentos; também reportou a extensão `pg_net` em `public` e políticas permissivas múltiplas. Estes resultados exigem classificação função a função:
- confirmar validação interna de papel/permissão e identidade em cada função;
- revogar `EXECUTE` a `PUBLIC`/anon e conceder apenas aos papéis necessários;
- não remover permissões administrativas legítimas sem validar os consumidores;
- rever políticas permissivas por tabela e acção, considerando a semântica OR do PostgreSQL;
- voltar a executar advisors e testes negativos de autorização depois das correções.

## 3. Ordem de aplicação proposta

1. Reconciliar PR #129 com a main e fechar os gates de CI/replay.
2. Aplicar as migrations de chat primeiro num projecto Supabase isolado/QA; validar políticas, RPCs, Storage e rollback.
3. Publicar a Edge Function de limpeza no ambiente QA e testar o worker agendado.
4. Executar E2E multi-conta e revisão de segurança/criptografia.
5. Só então aplicar migrations e função em produção numa janela controlada, com validação imediata das migrations ledger, RLS, RPCs e Storage.
6. Fazer uma única publicação web final depois de todos os gates funcionais e backend estarem aprovados. Não usar deployments Vercel repetidos como mecanismo de teste.

## 4. Critérios de autorização para produção

A aplicação só pode ser marcada como pronta quando todos os pontos abaixo tiverem evidência anexada:
- [ ] PR reconciliada com a main e integrada.
- [ ] CI completo no commit final.
- [ ] Replay integral desde base limpa no commit final.
- [ ] Testes SQL de replies, ocultação, tombstone, Storage e permissões aprovados.
- [ ] E2E real com duas contas/dispositivos e Storage API aprovado.
- [ ] Worker agendado, retry e monitorização validados.
- [ ] Advisors Supabase revistos; findings críticos/altos resolvidos ou formalmente aceites com mitigação.
- [ ] Marketplace e pagamentos testados com evidência bancária real, sem dados artificiais.
- [ ] Notificações push verificadas de ponta a ponta.
- [ ] QA visual cross-browser e regressão dos fluxos principais concluídos.
- [ ] Plano de aplicação e rollback específico aprovado.

## 5. Não fazer

- Não aplicar migrations de chat directamente em produção antes de validar a integração e os testes.
- Não activar grupos MLS nem apresentar o protocolo como auditado.
- Não libertar dinheiro com base apenas em comprovativo enviado pelo comprador.
- Não corrigir divergências históricas de stock por aproximação.
- Não expor service-role, dados bancários ou plaintext E2EE no cliente/logs.
- Não fazer deploy Vercel enquanto o limite de quota impedir uma publicação controlada.

## 6. Referências de trabalho
- PR #129 — https://github.com/TheRuralTeam/agrilinks/pull/129
- PR #134 — https://github.com/TheRuralTeam/agrilinks/pull/134
- Merge #134 — https://github.com/TheRuralTeam/agrilinks/commit/e01ed7090c9c0509a85a70fbae093e483dfa4ae4

Este documento regista o estado observado e os gates restantes. Não substitui evidência de execução, revisão humana ou autorização de operações bancárias.
