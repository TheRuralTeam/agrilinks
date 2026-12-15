# Gate de qualidade pré-deployment — AgriLink Web

Data: 2026-12-13  
Âmbito: aplicação Web, API/Edge Functions, Supabase e experiência responsiva.  
Exclusões: aplicação mobile nativa, alterações remotas de produção e deployment Vercel.

## Objectivo

Impedir que uma alteração avance para Preview/Production enquanto existirem falhas conhecidas de compilação, tipagem, testes, segurança, contratos de dados, migrações, acessibilidade ou comportamento funcional. CI verde é condição necessária, não prova suficiente de prontidão.

## Regras de bloqueio

- Qualquer erro de TypeScript, lint, teste, build, migration replay, SQL runtime ou auditoria de dependências bloqueia o deployment.
- Findings P0/P1 de segurança, autorização, perda/corrupção de dados, pagamentos, estado de encomendas ou logística bloqueiam o deployment.
- Não converter testes em permissivos, não ignorar erros, não reduzir cobertura para obter CI verde.
- Não usar dados reais de compradores, fornecedores, motoristas ou pagamentos em fixtures.
- Não executar migrations, DDL/DML, seed, reparação de ledger, pagamentos, merge ou deployment remoto sem autorização explícita.
- A Vercel não deve ser usada como substituto de testes locais/CI. A quota gratuita não pode ser contornada.

## Gate A — Integridade do repositório e dependências

- [ ] Lockfile consistente e instalação reproduzível com `npm ci`.
- [ ] `npm audit --audit-level=low` sem vulnerabilidades por resolver ou com excepção documentada e aprovada.
- [ ] Sem secrets, tokens, chaves privadas, service-role keys ou credenciais em código, artefactos ou logs.
- [ ] Migrations com nomes únicos, ordem determinística e sem dependências não versionadas.
- [ ] Imports, rotas, assets, variáveis de ambiente e configurações sem referências quebradas.
- [ ] Nenhum pacote novo sem justificação; preferir dependências já instaladas.

## Gate B — Frontend e TypeScript

- [ ] `npm run lint`.
- [ ] `npm run type-check:strict`.
- [ ] `npm test -- --run`.
- [ ] `npm run build` com variáveis públicas de CI válidas e sem segredos de produção.
- [ ] Verificar estados loading, empty, success, error, disabled e retry.
- [ ] Verificar erros assíncronos, cancelamento de pedidos, race conditions e actualização de estado após unmount.
- [ ] Verificar formulários: validação no cliente e no servidor, prevenção de duplo submit e feedback inequívoco.
- [ ] Verificar paginação, filtros, ordenação, estados vazios e limites de resultados.
- [ ] Verificar uploads: tipo, tamanho, progressão, cancelamento, falha e permissões.
- [ ] Verificar mapas, geocoding e serviços externos com timeout, indisponibilidade e resposta inválida.
- [ ] Verificar que nenhum estado comercial, financeiro ou logístico é inferido de outro estado.

## Gate C — Backend, API e Edge Functions

- [ ] Deno check de todas as Edge Functions, incluindo funções partilhadas e imports transitivos.
- [ ] Testes unitários de validação, autorização, idempotência, retries e classificação de erros.
- [ ] Validar autenticação, ownership, papel, permissões e autorização no servidor; nunca confiar apenas no frontend.
- [ ] Validar entradas: UUID, enum, limites numéricos, datas, coordenadas, MIME type, tamanho e payload.
- [ ] Verificar timeouts, retries com backoff, idempotency keys e protecção contra duplicação.
- [ ] Verificar CORS, rate limiting, logs sem dados pessoais/sensíveis e respostas sem stack traces.
- [ ] Confirmar que erros de providers externos não deixam operações em estado intermédio inconsistente.
- [ ] Confirmar que as operações críticas são transaccionais ou recuperáveis.

## Gate D — Supabase, SQL, RLS e migrações

- [ ] Clean replay integral desde uma base vazia, com a mesma versão de Supabase CLI usada no CI.
- [ ] Testes SQL runtime isolados para RPCs, triggers, constraints, grants, RLS e cenários concorrentes.
- [ ] Testar acesso por anon, authenticated (cada papel relevante) e service_role.
- [ ] Testar acesso cruzado: utilizador A não lê nem altera dados privados do utilizador B.
- [ ] Verificar SECURITY DEFINER, search_path fixo, EXECUTE grants e ausência de privilégios excessivos.
- [ ] Verificar overloads antigos, triggers duplicados, policies permissivas, funções órfãs e dependências.
- [ ] Comparar schema local com catálogo remoto apenas em modo read-only; documentar drift.
- [ ] Não executar db push, migration repair ou DDL/DML remoto como parte do gate.
- [ ] Para produção: backup restaurável e ensaiado, ledger reconciliado e plano forward/rollback aprovado antes de qualquer alteração.

## Gate E — Segurança e privacidade

- [ ] Threat review de autenticação, sessão, autorização, escalada de privilégios e IDOR.
- [ ] Dados bancários, documentos, localização e evidência de entrega protegidos por RLS e Storage policies.
- [ ] URLs assinados com validade adequada; buckets privados quando aplicável.
- [ ] Sem exposição de dados pessoais em logs, analytics, erros ou notificações.
- [ ] Verificar XSS, injection, open redirects, CSRF quando aplicável, upload malicioso e abuso de endpoints.
- [ ] Testar expiração/revogação de sessão e alteração de permissões durante operações.
- [ ] Revisão de segurança independente para fluxos financeiros e custódia.

## Gate F — UI/UX, acessibilidade e responsividade

- [ ] Rever fluxos completos por papel: comprador, fornecedor, motorista, agente e administrador.
- [ ] Testar larguras 320, 360, 390, 768, 1024, 1280 e 1440 px; sem overflow horizontal nem controlos cortados.
- [ ] Verificar navegação por teclado, foco visível, labels, nomes acessíveis, contraste e hierarquia semântica.
- [ ] Verificar dialogs, drawers, dropdowns, tabelas, menus e notificações em touch e teclado.
- [ ] Verificar estados de loading, skeleton, vazio, erro, sucesso, confirmação e cancelamento.
- [ ] Verificar consistência de espaçamento, tipografia, cores, ícones, botões, formulários e feedback.
- [ ] Evitar acções destrutivas sem confirmação; tornar consequências e estado actual claros.
- [ ] Verificar legibilidade, densidade de informação e prevenção de erros em ecrãs pequenos.
- [ ] Validar idioma pt-AO, moeda Kz, datas e fuso Africa/Luanda.
- [ ] Executar auditoria automatizada de acessibilidade e revisão manual dos fluxos críticos.

## Gate G — Testes funcionais Web e resiliência

- [ ] E2E autenticado por papel e com dados sintéticos isolados.
- [ ] Refresh, back/forward, deep links, sessão expirada e recuperação de sessão.
- [ ] Offline, reconexão, timeout, retry, duplo clique, pedido repetido e respostas fora de ordem.
- [ ] Uploads e downloads em rede lenta/interrompida.
- [ ] Testar fluxos em Chromium e pelo menos mais um motor de browser suportado.
- [ ] Testar erros de permissões de localização/notificações e APIs indisponíveis.
- [ ] Validar persistência local e recuperação após fecho/reabertura do separador.
- [ ] Registar evidências reproduzíveis: versão, commit, browser, viewport, papel, passos e resultado.

## Gate H — Fluxos críticos AgriLink

- [ ] Pré-compra: criar, aceitar/recusar, expirar e cancelar sem estados contraditórios.
- [ ] Negociação: comprador, fornecedor e motorista aprovam apenas a sua própria decisão.
- [ ] Logística: atribuição válida, recolha, trânsito, tracking, prova de entrega e recepção.
- [ ] GPS: amostra persistida antes da rede, idempotência, ordem temporal, autorização e reconexão.
- [ ] Financeiro: intenção, crédito bancário confirmado independentemente, reconciliação e alocação são estados separados.
- [ ] Nenhum recibo enviado pelo comprador liberta fundos.
- [ ] Nenhum pagamento, alocação ou payout duplicado em retries/cancelamentos/falhas.
- [ ] Liquidação só depois de todas as condições financeiras e logísticas aplicáveis.
- [ ] Histórico e comprovativos preservados, acessíveis apenas a participantes autorizados e administração competente.

## Critério de decisão

Estados possíveis:
1. Em desenvolvimento — não validado.
2. Em validação — testes em curso.
3. Aprovado em ambiente isolado — gates automatizados e revisão local aprovados.
4. Aprovado em Preview — E2E e revisão visual no commit exacto aprovados.
5. Aprovado em produção — evidência remota e smoke tests aprovados.
6. Certificado E2E — todos os fluxos e gates funcionais, financeiros e logísticos aprovados.

Não avançar para o estado seguinte por inferência. Um deployment Preview não certifica produção. CI verde não certifica o negócio. A aprovação de código não autoriza migrations remotas.

## Estado desta revisão — PR #130

- PR aberto, Draft e não merged.
- O clean migration replay e o workflow SQL de elegibilidade de motoristas passaram no HEAD anterior à correcção de tipagem.
- A CI falhou na verificação TypeScript por inferência demasiado estreita do tipo de `crypto.randomUUID()` no parâmetro de teste de `createQueuedFreightLocation`; a assinatura foi corrigida para aceitar explicitamente `string`, mantendo a geração UUID por omissão.
- A CI, clean replay e workflow SQL estão a ser reexecutados no novo HEAD. Não assumir aprovação até consultar os resultados desse SHA.
- Os testes da outbox ainda usam store em memória; falta testar IndexedDB real no browser, persistência após reload, múltiplos separadores e quota.
- A Vercel Preview continua sujeita ao limite de deployments do plano Free; não tentar contornar o limite.
- Nenhuma migration foi aplicada ao Supabase remoto.

Última correcção registada: `5a8ba23` — `fix(gps): aceita identificadores estáveis nos testes da fila`.
