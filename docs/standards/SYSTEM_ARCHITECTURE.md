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
