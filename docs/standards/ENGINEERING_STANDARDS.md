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
