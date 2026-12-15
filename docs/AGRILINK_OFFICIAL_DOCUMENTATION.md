# AGRILINK — DOCUMENTAÇÃO OFICIAL CONSOLIDADA

**Design System · System Architecture · Database · Security · Business Flows · Engineering · Mobile**

Data da baseline: 11-12-2026. Repositório: TheRuralTeam/agrilinks. Projeto Supabase: AgriLink (ref oqcrfqtlfqwrxxmsjpaf).

Este ficheiro consolida os sete documentos normativos separados em docs/standards/. Os documentos individuais são a unidade de manutenção recomendada; atualizar ambos na mesma PR quando alterar esta especificação.

---

# AgriLink — Design System oficial

**Fonte canónica:** design-system/tokens.json (v1.0.0).  
**Adapters:** design-system/tokens.css, tailwind.config.ts e src/index.css.  
**Contrato:** design-system/components.md.

## 1. Decisão de identidade

O manifesto existente no repositório é a referência oficial inicial. A paleta proposta anteriormente na conversa (#176B45, Inter, etc.) era apenas uma sugestão e não substitui a implementação real. Não alterar a identidade sem aprovação e migração completa.

## 2. Tokens efetivamente observados

| Token | Valor |
|---|---|
| Brand primary | #08803C |
| Brand field | #06582C |
| Brand sprout | #6CC24A |
| Brand amber | #F2A030 |
| Brand tomato | #E5482F |
| On primary | #FFFFFF |
| Text primary | #1E2A24 |
| Text secondary | #515A53 |
| Text disabled | #69736C |
| Canvas/card/raised/subtle | #FAF8F3 |
| Border default | #D7E0D7 |
| Border strong | #768476 |
| Success | #06582C |
| Warning | #F2A030 |
| Danger | #A1241B |
| Info | #06582C |
| Font | Plus Jakarta Sans |
| Spacing | base 4 px; escala 0, 4, 8, 12, 16, 20, 24, 32, 40, 48, 64 px |
| Radius | control/card/panel 12 px; pill 999 px |
| Controls | altura mínima 44 px; alvo de toque 44 px |
| Icons | outline, stroke 1.8, tamanho padrão 20 px |
| Breakpoints | compact 360, medium 640, expanded 1024, wide 1280 px |

Tipografia: pesos 400, 500, 600, 700, 800; line-height 1.2, 1.5 e 1.7; escala display 48, h1 40, h2 32, h3 24, body 16, bodySmall 14 e caption 12 px.

## 3. Semântica

- Primary: ações prioritárias e identidade.
- Field: variante escura para contraste.
- Sprout: acento de marca, não substitui automaticamente sucesso.
- Amber: aviso; usar foreground escuro.
- Tomato: acento visual; não equivale automaticamente a erro.
- Success/warning/danger/info: texto e ícone acompanham a cor.
- Canvas: linho claro #FAF8F3; não assumir branco como fundo universal.

## 4. Componentes e estados

O contrato existente define Button, TextField/SearchField, Select/Quantity/Date/Location, ProductCard, UserIdentity, StatusLabel, Tabs/Filter/Sort, ListRow/DataSummary, Dialog/Sheet/Confirmation, Empty/Loading/Error/Offline e NavigationItem.

Todo controlo deve ter nome acessível, foco visível na web, estado pressed nativo, alvo mínimo 44 px, estado disabled/loading anunciado, prevenção de duplo submit e erro textual associado ao campo. Não duplicar componentes antes de pesquisar src/components/ui, src/components, src/features e o cliente móvel.

## 5. Ícones, imagens e motion

O package contém lucide-react e Font Awesome. Norma para novos componentes: preferir Lucide; manter componentes existentes até migração planeada. Ícones funcionais precisam de nome acessível. Imagens de produtos devem representar dados reais, não inventar stock ou disponibilidade. Respeitar prefers-reduced-motion.

## 6. Acessibilidade

Objetivo WCAG 2.2 AA; não declarar certificação sem auditoria. Testar contraste, teclado, foco, labels, erros, semântica, leitores de ecrã, zoom 200%, texto ampliado, toque e movimento reduzido.

## 7. Inconsistências observadas a resolver

1. tokens.json declara tema light, mas Tailwind ativa classe dark e src/index.css define .dark com os mesmos valores claros. Decidir se dark mode existe; não anunciar suporte antes de tokens reais e testes.
2. Canvas/card/raised/subtle são todos #FAF8F3. Confirmar se a falta de hierarquia de superfície é intencional.
3. tokens.css contém adapter literal e src/index.css contém HSL paralelos. design:check existe; torná-lo gate obrigatório e verificar consumidores/aliases.
4. Tailwind mapeia vários raios para o mesmo radius card; validar intenção.
5. Breakpoints customizados coexistem com breakpoints padrão Tailwind. Documentar mapeamento e evitar mistura acidental.
6. Lucide e Font Awesome coexistem; padronizar novos componentes e migrar incrementalmente.
7. components.md é contrato, não catálogo exaustivo. Criar inventário com caminho, uso, props, estados e owner.

## 8. Alteração de tokens

Atualizar manifesto, adapters e consumidores; executar npm run design:check, lint, type-check, testes e build; validar capturas e acessibilidade; atualizar documentação e justificar migração. Não editar apenas CSS de um módulo para redefinir marca.

## 9. Estado

A fundação está versionada. design-system/implementation-status.md declara expressamente que não é migração visual completa nem certificação de acessibilidade. Manter essa distinção até haver evidência.


---

# AgriLink — System Architecture

## 1. Stack observada

O package do repositório web declara React 18, TypeScript, Vite, Tailwind, Radix/shadcn, React Router 7, TanStack Query, Supabase JS, Recharts, Vitest, ESLint e Prettier. Vercel consta na documentação operacional existente como hosting web. Supabase é o backend principal identificado.

O package contém Mapbox GL/react-map-gl, Leaflet/react-leaflet e Google Maps API. A coexistência não prova que todos os providers estejam ativos. Fazer inventário de uso antes de consolidar.

## 2. Arquitetura lógica-alvo

~~~mermaid
flowchart TB
 WEB[Web React TypeScript] --> API[Supabase Data API RPC]
 MOBILE[Mobile React Native Expo] --> API
 WEB --> EDGE[Supabase Edge Functions]
 MOBILE --> EDGE
 API --> DB[(PostgreSQL)]
 API --> AUTH[Supabase Auth]
 API --> STORAGE[Supabase Storage]
 API --> RT[Supabase Realtime]
 EDGE --> DB
 EDGE --> MAIL[Email provider]
 EDGE --> MAP[Maps geocoding]
 GH[GitHub CI] --> VERCEL[Vercel web deployment]
~~~

Diagrama lógico de referência a validar por integração; não é inventário de todos os caminhos ativos.

## 3. Domínios observados no código

src/features inclui auth, freight, guest-session, maps, marketplace, orders, p2p, payments, products, sourcing e wallet. Outros domínios presentes no banco: users/profiles, agentes, mensagens, notificações, contratos, pagamentos, transporte, sourcing, auditoria e legal/compliance.

Manter fronteiras explícitas entre identidade, marketplace, checkout/orders, pagamentos, logística, agentes, sourcing, wallet, comunicação, administração, mapas e IA.

## 4. Limites arquiteturais

- Frontend não é autoridade para preço, stock, estados, permissões ou pagamento.
- Operações multi-entidade devem ser transacionais no banco ou server-side.
- Edge Functions validam identidade, autorização e payload.
- Realtime transporta eventos, não substitui autorização nem persistência.
- Email/push assíncronos não devem reverter transação comercial.
- Integrações externas exigem timeout, rate limit, retry/backoff, idempotência e observabilidade.
- Service role nunca pode chegar ao browser ou app.

## 5. Dívida de consolidação

Inventariar todos os mapas e escolher provider primário/fallback com limites e custo documentados. Não remover dependências sem mapear páginas e testes. O repositório mobile não foi inspecionado nesta passagem; confirmar commit, SDK, navegação, serviços e contratos antes de fechar arquitetura multiplataforma.

## 6. Ambientes e deploy

Separar local/teste, Preview/Staging e Production, com projeto Supabase, URLs, buckets, callbacks Auth e secrets próprios. Migrations e frontend têm gates distintos. Registar commit SHA, migration versions, deployment ID, testes e smoke tests.

## 7. Resiliência

Idempotency keys em checkout/pagamento/entrega; outbox persistente; retries limitados; timeouts; logs estruturados sem segredos/PII; backups e recuperação testada; degradação explícita de serviços externos.

## 8. Diagramas obrigatórios

Para cada módulo de alto risco manter C4 context/container, sequência, máquina de estados, modelo de dados, autorização e pontos de falha. Atualizar na mesma PR que altera o fluxo.


---

# AgriLink — Database Design e fotografia remota

## 1. Fonte e data

Fotografia read-only do Supabase AgriLink, ref oqcrfqtlfqwrxxmsjpaf, região sa-east-1, PostgreSQL 17.6.1.005, em 11-12-2026. Não foram lidos valores de negócio nem dados pessoais.

## 2. Inventário observado

- 159 tabelas em todos os schemas.
- 95 tabelas public.
- 249 migrations registadas no histórico remoto.
- Última migration observada: 20261209015356 agrilink_representative_custody_admin_projection.
- Schemas: public, private, security, auth, storage, realtime, vault, cron, net e supabase_migrations.
- Todas as 95 tabelas public indicaram RLS ativo na listagem compacta; isto não comprova policies seguras.
- 26 Edge Functions estavam ACTIVE no inventário separado.

## 3. Amostra de tabelas de domínio

| Domínio | Tabelas observadas |
|---|---|
| Identidade | users, public_user_profiles, user_roles, admin_permissions |
| Marketplace | products, product_likes, product_comments, market_prices |
| Compras | orders, pre_orders, marketplace_cart_orders, proforma_invoices |
| Pagamentos | payment_intents, payment_attempts, payment_allocations, payment_refunds, payment_idempotency_keys, payment_institutions, authorized_payment_reconciliations |
| P2P | p2p_orders, p2p_matches, p2p_beneficiaries, p2p_beneficiary_accounts, p2p_disputes, p2p_audit_logs |
| Logística | freight_loads, freight_load_locations, freight_load_location_history, freight_tracking_locations, freight_load_events, freight_delivery_evidence, driver_vehicles, driver_licenses, freight_settlements |
| Agentes | agent_referrals, agent_tasks, agent_events, agent_approvals, commissions |
| Sourcing | sourcing_requests, sourcing_supplier_leads, sourcing_supplier_quotes, sourcing_purchases, sourcing_activity_events |
| Comunicação | messages, conversations, notifications, email_outbox, push_subscriptions, notification_push_queue |
| Financeiro | wallets, transactions, marketplace_payouts, marketplace_payout_beneficiaries, marketplace_payout_audit |
| Auditoria/legal | audit_logs, order_transaction_events, legal_document_versions, legal_document_acceptances |
| Privado | private.identity_verification_cases, private.identity_verification_events, private.marketplace_payout_beneficiary_details |

A lista é representativa, não substitui export completo.

## 4. Relações confirmadas

A introspeção confirmou FKs de products.user_id, orders.user_id, pre_orders.user_id, messages.sender_id/receiver_id, agent_referrals.agent_id/referred_user_id, freight_loads.driver_id/created_by, freight_delivery_evidence.driver_id, payment_allocations.recipient_user_id e marketplace_payouts.recipient_user_id/paid_by para users.id.

~~~mermaid
erDiagram
 USERS ||--o{ PRODUCTS : publishes
 USERS ||--o{ ORDERS : places
 USERS ||--o{ PRE_ORDERS : places
 USERS ||--o{ MESSAGES : sends_or_receives
 USERS ||--o{ AGENT_REFERRALS : participates
 USERS ||--o{ FREIGHT_LOADS : drives_or_creates
 USERS ||--o{ PAYMENT_ALLOCATIONS : receives
 USERS ||--o{ MARKETPLACE_PAYOUTS : receives_or_approves
~~~

Diagrama parcial de FKs observadas; não é ERD completo.

## 5. Colunas confirmadas (amostra)

public.users inclui id uuid PK, email, phone, full_name, identity_document, province_id, municipality_id, email_verified, phone_verified, created_at, updated_at, avatar_url, agent_code, referred_by_agent_id, user_type enum (agente, agricultor, comprador, motorista), verified, verified_at, verified_by, is_root_admin, is_super_root, load_capacity_kg, auth_provider, email_provider e cover_url.

public.products inclui id, user_id, product_type, quantity numeric, price numeric, province_id, municipality_id, photos, status, coordenadas, category, reserved_quantity, unit, sale_unit, min_order_quantity, package_weight_kg, product_variety, product_condition e packaging_type. Foram observadas constraints quantity >= 0, price > 0 e unidades permitidas.

## 6. Inconsistências e riscos

1. Comparar as 249 migrations remotas com os ficheiros versionados; identificar versões remotas sem ficheiro, migrations locais pendentes e diferenças de checksum. Não fazer reset/rebuild.
2. Há modelos P2P e marketplace; documentar fronteiras para evitar estados e chamadas cruzadas.
3. Advisors reportou 77 FKs sem índice de cobertura e 70 índices não usados. Medir workload antes de criar/remover índices.
4. Advisors reportou 31 tabelas com RLS ativo e sem policies. Algumas podem ser privadas/inacessíveis por intenção; validar grants e consumidores.
5. Gerar snapshot completo de colunas, tipos, defaults, constraints, índices, policies, views, triggers e RPCs por domínio.

## 7. Regras

UUID quando apropriado; FK explícita; dinheiro em numeric; timestamps timestamptz UTC; quantidade sempre com unidade; estados controlados; constraints no banco para invariantes; índices guiados por query plans; dados sensíveis em schemas privados; histórico financeiro append-only; concorrência e stock em transações.

## 8. Migrations

Nunca editar migration aplicada nem resetar produção. Criar migration nova, testar em branch/base isolada, rever RLS/grants/FKs/triggers/RPCs, comparar histórico remoto e local, preparar backup/rollback, aplicar apenas com aprovação e confirmar schema remoto após execução. Distinguir ficheiro no Git, migration aplicada e feature validada.


---

# AgriLink — Security Architecture

## 1. Modelo de confiança

Browser, app, parâmetros URL, inputs, uploads, webhooks e mensagens externas são não confiáveis. Backend/database são autoridades para identidade, permissões, stock, preço, transição de estado e liquidação.

## 2. Identidade e autorização

- Supabase Auth gere identidade e sessão.
- Claims de autorização devem vir de fonte controlada pelo servidor; não usar user_metadata editável pelo utilizador.
- RLS em schemas expostos; policies combinam role com ownership/tenant/permission.
- UPDATE exige SELECT policy e USING + WITH CHECK.
- SECURITY DEFINER só quando indispensável, com search_path fixo, validação explícita de auth.uid/role e EXECUTE mínimo.
- Views devem ser avaliadas para security_invoker ou grants restritos.
- Storage requer policies separadas para leitura, escrita, substituição e remoção.

## 3. Segredos e dados pessoais

Nunca expor service_role/secret keys, tokens PSP, credenciais SMTP ou chaves privadas em clientes. Usar secrets server-side. Não colocar BI, email, telefone, GPS privado, comprovativos ou dados bancários em logs públicos. Uploads exigem allowlist MIME/extensão/tamanho e validação do conteúdo. Downloads privados usam URLs assinadas e expiração.

## 4. Findings read-only Supabase (11-12-2026)

Advisors completou checks de security, performance e health. Findings:

| Finding | Severidade | Quantidade |
|---|---:|---:|
| Public Can Execute SECURITY DEFINER Function | Warning | 3 |
| Leaked Password Protection Disabled | Warning | 1 |
| Auth RLS Initialization Plan | Warning | 137 |
| Signed-In Users Can Execute SECURITY DEFINER Function | Warning | 129 |
| Extension in Public (pg_net) | Warning | 1 |
| Multiple Permissive Policies | Warning | 184 |
| Auth DB Connection Strategy | Info | 1 |
| RLS Enabled No Policy | Info | 31 |
| Unindexed foreign keys | Info | 77 |
| Unused Index | Info | 70 |

Exemplos anon SECURITY DEFINER: get_current_legal_documents(), submit_public_contact(...), validate_agent_code(...). Exemplos authenticated incluem accept_freight_load(...), accept_legal_document(...), accept_p2p_match(...), accept_sourcing_supplier_quote(...) e admin_accept_pre_order_with_freight(...). Um finding não prova exploração; é necessário rever código, grants, impacto e intenção.

## 5. Remediação

1. Exportar findings completos com ID, recurso, role, grant, policy e owner.
2. Rever todas as 132 ocorrências SECURITY DEFINER, search_path, auth.uid, autorização, parâmetros, efeitos e grants.
3. Revogar EXECUTE excessivo sem quebrar chamadas legítimas.
4. Ativar leaked password protection e testar UX de registo/login.
5. Rever policies permissivas e a semântica OR; executar testes negativos por perfil.
6. Otimizar chamadas auth nas policies em lotes e medir.
7. Avaliar migração de pg_net e índices em janela controlada.
8. Reexecutar Advisors e testes de acesso positivo/negativo.

## 6. Segurança financeira

Comprovativo do comprador não confirma crédito. Separar submissor e revisor. Congelar snapshot de conta/beneficiário/valor/moeda/referência. Idempotência em webhooks, confirmação, alocação, estorno e payout. Não ativar escrow/custódia ou conta sem prova institucional, autorização e validação jurídica/operacional. Ledger append-only.

## 7. Incidentes

Definir severidade, contenção, rotação de secrets, revogação de sessões, preservação de evidências, recuperação e comunicação. Nunca inserir credenciais em issues, commits ou logs.


---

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


---

# AgriLink — Engineering Standards e manutenção

## 1. Stack observada

package.json declara React 18, TypeScript 5, Vite 8, Tailwind 3, React Router 7, TanStack Query 5, Supabase JS 2, Radix UI, lucide-react, Font Awesome, Vitest 5, ESLint 9 e Prettier 3. Scripts: build, lint, test, type-check:strict, design:check e audit:migrations. Confirmar lockfile/versões instaladas antes de upgrades.

## 2. Organização

Diretórios observados: src/components, src/features, src/contexts, src/hooks, src/integrations, src/layouts, src/lib, src/pages, src/types, supabase/migrations, supabase/functions, supabase/tests e design-system. Novos domínios preferem src/features/<domain>; UI partilhada em src/components/ui. Não refatorar em massa sem mapear imports, rotas, testes e deploy.

## 3. Checks obrigatórios

Executar conforme aplicável:
- npm ci (ou package manager definido pelo lockfile)
- npm run design:check
- npm run lint
- npm run type-check:strict
- npm run test -- --run
- npm run build
- npm run audit:migrations
- testes SQL numa base isolada
- E2E por perfil para fluxos críticos

Registar comando, ambiente, resultado e link CI. Não afirmar testes sem output.

## 4. Git e PR

Branch curta por tarefa a partir de base atualizada; PRs pequenas por domínio; proteger main; exigir review e checks; não fazer force push em branch partilhada; comparar commits/migrations/lockfiles de branches divergentes; não integrar automaticamente sem rever Preview; atualizar documentação na mesma PR.

## 5. Migrations

Nunca editar migration aplicada nem resetar produção. Migration nova, aditiva quando possível, testada isoladamente; rever RLS, grants, FKs, índices, triggers, RPCs e rollback. Distinguir ficheiro no Git, aplicado em staging, aplicado em produção e feature validada.

## 6. Observabilidade

Logs estruturados com correlation ID, actor pseudonimizado, domínio, ação, resultado e duração. Sanitizar payloads. Medir checkout, pagamentos, entregas, notificações, Edge Functions e queries lentas. Alertas com owner, severidade e runbook.

## 7. Releases

Confirmar commit/branch; review; CI verde; migrations aprovadas; Preview/staging validado; smoke tests e permissões; aprovação de produção; deploy; smoke tests em produção; monitorização; rollback se necessário. Deploy Ready não prova fluxo comercial.

## 8. Manutenção documental

Atualizar tokens, ERD, arquitetura, security model, fluxos, runbooks e inventários na mesma PR da alteração. Rever trimestralmente. Marcar cada afirmação como Observada, Aprovada, Proposta ou Pendente.


---

# AgriLink — Mobile Design Guidelines

## 1. Objetivo

Manter identidade e semântica comercial iguais à web, respeitando padrões Android/iOS. Consumir design-system/tokens.json ou pacote partilhado gerado; não criar paleta paralela.

## 2. Estado de auditoria

design-system/implementation-status.md no repositório web regista contrato de componentes e inventário de rotas web/mobile. Esta passagem não inspecionou TheRuralTeam/mobileagri. Portanto não certifica tokens, navegação, versão Expo, bibliotecas, paridade funcional ou build móvel. Revalidar rotas e contratos no código mobile atual.

## 3. Regras visuais

- Plus Jakarta Sans e tokens de marca do manifesto.
- Alvos de toque mínimos 44 px; 48 dp quando ergonomicamente adequado.
- Safe area, teclado, notch, orientação e gesto de voltar.
- Texto escalável, labels persistentes, erros junto aos campos.
- Tabelas convertidas em listas/linhas; não comprimir layout desktop.
- Bottom navigation limitada aos destinos principais por perfil.
- Respeitar status bar, navegação nativa, contraste e reduced motion.
- Estados offline/loading/error/success explícitos; dados em cache não devem parecer atuais.
- Pedir permissões de localização, câmara, ficheiros e notificações no contexto de uso.

## 4. Paridade

Manter matriz Web/Mobile para autenticação, marketplace, pesquisa, detalhe, publicação, carrinho, cotações, encomendas, pagamentos, comprovativos, cargas, tracking, prova de entrega, mensagens, notificações, perfil e suporte.

Paridade significa mesmas regras, dados, permissões, estados e resultados; não telas idênticas. Se uma ação não existe numa plataforma, informar claramente e nunca simular sucesso.

## 5. Testes

Testar Android físico/emulador e iOS em simulador/dispositivo quando disponível. Validar ecrãs pequenos, densidades, teclado, rotação, offline, retomada, permissões negadas, notificações, uploads e deep links. Comparar capturas com dados e estado equivalentes.

## 6. Build e release

Registar versões Expo/React Native, SDK, runtime, plugins, permissões, signing, canais e variáveis. Separar builds dev/preview/production. Não declarar iOS validado sem execução em simulador ou dispositivo iOS suportado.

## 7. Próxima auditoria mobile

Abrir repositório, identificar branch/commit, conferir manifesto e adapters, inventariar componentes/rotas, comparar chamadas Supabase/Edge Functions e produzir matriz de paridade. Só depois fechar arquitetura multiplataforma.


---

## Governança e regra obrigatória

Aplicam-se a hierarquia de fontes de verdade, o checklist obrigatório de PR, os critérios de bloqueio e a política de manutenção descritos em docs/standards/README.md. Toda a alteração deve reutilizar os tokens existentes, validar frontend/backend, rever permissões/RLS, testar idempotência e concorrência, atualizar documentação e apresentar evidência verificável. Esta baseline não é certificação de segurança, acessibilidade ou prontidão de produção.
