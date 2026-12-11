## Resumo

<!-- O que muda e porquê? -->

## Problema relacionado

<!-- Issue, incidente ou requisito. Escreva N/A quando não existir. -->

## Tipo de alteração

- [ ] Funcionalidade
- [ ] Correcção
- [ ] Segurança
- [ ] Base de dados / migration
- [ ] Testes / QA
- [ ] Documentação
- [ ] Refactor / manutenção

## Âmbito e impacto

- Componentes afectados:
- Perfis/actores afectados:
- Impacto em dados ou permissões:
- Risco de regressão:

## Design System e normas oficiais

- [ ] Segui docs/standards/README.md e o Design System oficial.
- [ ] Reutilizei tokens e componentes existentes; exceções justificadas.
- [ ] Avaliei desktop, tablet e mobile.
- [ ] Atualizei os documentos afetados.
- [ ] Não introduzi dados fictícios nem estados de sucesso simulados.

## Validação executada

- [ ] npm run design:check
- [ ] npm run type-check:strict
- [ ] npm run lint
- [ ] npm run test -- --run
- [ ] npm run audit:migrations (quando aplicável)
- [ ] npm run build
- [ ] Testes SQL/E2E por perfil (quando aplicável)
- [ ] Não aplicável (justificar)

**Evidências e resultados:**

## Base de dados e configuração

- [ ] Sem migrations nem alterações de configuração
- [ ] Migrations adicionadas e ordem/dependências verificadas
- [ ] RLS, grants, RPCs e permissões revistos
- [ ] Segredos mantidos fora do repositório
- [ ] Plano de aplicação/rollback documentado

## Segurança e privacidade

- [ ] Autorização validada no backend, não apenas na UI
- [ ] Idempotência/concorrência consideradas quando aplicável
- [ ] Dados GPS/documentos protegidos quando aplicável
- [ ] Sem credenciais, dados pessoais ou dados bancários reais

## Estado de release

- [ ] Apenas implementado
- [ ] Testado localmente / ambiente isolado
- [ ] Preview validado
- [ ] Production deployment confirmado
- [ ] E2E em produção validado com autorização

> Não marque deployment ou validação de produção sem evidência verificável.

## Checklist final

- [ ] O diff está limitado ao objetivo do PR.
- [ ] Adicionei/atualizei testes ou justifiquei a ausência.
- [ ] Não introduzi migrations duplicadas nem alterei migrations já aplicadas.
- [ ] Não fiz merge nem deploy sem revisão e autorização apropriadas.
