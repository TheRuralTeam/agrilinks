## Resumo

<!-- O que muda e porquê? -->

## Problema relacionado

<!-- Issue, incidente ou requisito. Escreva "N/A" quando não existir. -->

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

## Validação executada

- [ ] `npm run type-check:strict`
- [ ] `npm run lint`
- [ ] `npm test -- --run`
- [ ] `npm run audit:migrations` (quando aplicável)
- [ ] `npm run build`
- [ ] Testes manuais por perfil (indicar quais)
- [ ] Não aplicável (justificar)

**Evidências e resultados:**

## Base de dados e configuração

- [ ] Sem migrations nem alterações de configuração
- [ ] Migrations adicionadas e ordem/dependências verificadas
- [ ] RLS, grants e permissões revistos
- [ ] Segredos mantidos fora do repositório
- [ ] Plano de aplicação/rollback documentado

## Segurança e privacidade

- [ ] Sem credenciais, dados pessoais ou dados bancários reais
- [ ] Autorização validada no backend, não apenas na UI
- [ ] Idempotência/concorrência consideradas quando aplicável
- [ ] Dados GPS/documentos protegidos quando aplicável

## Estado de release

- [ ] Apenas implementado
- [ ] Testado localmente / em ambiente isolado
- [ ] Preview validado
- [ ] Production deployment confirmado
- [ ] E2E em produção validado com autorização

> Não marque deployment ou validação de produção sem evidência verificável.

## Checklist final

- [ ] O diff está limitado ao objectivo do PR.
- [ ] Actualizei a documentação necessária.
- [ ] Adicionei/actualizei testes ou justifiquei a ausência.
- [ ] Não introduzi migrations duplicadas nem alterei migrations já aplicadas.
- [ ] Não fiz merge nem deploy sem revisão e autorização apropriadas.