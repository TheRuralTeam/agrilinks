# Documentação técnica e operacional — AgriLink

Esta pasta reúne documentação de arquitectura, operação, segurança, QA, publicação e normas oficiais. O [README principal](../README.md) continua a ser o painel executivo; os documentos especializados guardam procedimentos e critérios.

## Documento oficial consolidado

[AGRILINK_OFFICIAL_DOCUMENTATION.md](AGRILINK_OFFICIAL_DOCUMENTATION.md) — documento único com os sete capítulos normativos completos.

## Normas oficiais de produto, design e engenharia

A partir desta documentação, todas as novas funcionalidades e alterações devem seguir os padrões definidos em [docs/standards](standards/README.md).

| Documento | Finalidade |
|---|---|
| [Índice e governança oficial](standards/README.md) | Hierarquia de fontes de verdade, regras obrigatórias, checklist de PR e manutenção |
| [Design System](standards/DESIGN_SYSTEM.md) | Tokens reais, componentes, estados, acessibilidade e inconsistências |
| [System Architecture](standards/SYSTEM_ARCHITECTURE.md) | Arquitetura lógica, módulos, integrações e resiliência |
| [Database Design](standards/DATABASE_DESIGN.md) | Fotografia remota, tabelas, relações, migrations e riscos |
| [Security Architecture](standards/SECURITY_ARCHITECTURE.md) | RLS, funções privilegiadas, segredos e findings Supabase |
| [Business Flows](standards/BUSINESS_FLOWS.md) | Contratos de compras, pagamentos, logística e agentes |
| [Engineering Standards](standards/ENGINEERING_STANDARDS.md) | Código, testes, PR, CI/CD, releases e manutenção |
| [Mobile Design Guidelines](standards/MOBILE_DESIGN_GUIDELINES.md) | Identidade e paridade funcional web/mobile |

## Documentação operacional existente

| Documento | Finalidade |
|---|---|
| [Estado operacional e release](operations/PROJECT_STATUS_AND_RELEASE.md) | Estado conhecido, bloqueios, evidências e sequência de release |
| [Runbook Vercel](operations/VERCEL_PRODUCTION_RUNBOOK.md) | Publicação, Build Logs, rollback e evidência |
| [Pré-compras do fornecedor](operations/SUPPLIER_PREORDERS_RUNBOOK.md) | RLS, trigger, Realtime e testes comprador-fornecedor |
| [Tracking e entregas](operations/FREIGHT_TRACKING_RUNBOOK.md) | Tracking, offline, permissões e entregas |
| [Segurança e dados](operations/SECURITY_AND_DATA_HANDLING.md) | Acesso, GPS, dados pessoais, pagamentos e segredos |
| [QA e release checklist](qa/RELEASE_QA_CHECKLIST.md) | Critérios mínimos de validação |

## Convenções de estado

- **Integrado:** código incluído na branch indicada.
- **Migration no repositório:** ficheiro SQL versionado; não prova aplicação remota.
- **Aplicado em ambiente:** execução remota confirmada por ferramenta/evidência.
- **Preview Ready:** deployment preview compilado; não é produção.
- **Production Ready:** deployment de produção terminou com sucesso.
- **Validado E2E:** fluxo completo testado com perfis relevantes.
- **Pendente de evidência:** não declarar concluído sem logs, consulta ou teste.

## Princípios

1. Não documentar como concluído o que não foi verificado.
2. Não colocar tokens, passwords, service-role keys, OTPs ou dados pessoais reais na documentação.
3. Registar datas, commit SHA, ambiente, resultado e evidência de cada release.
4. Documentar comportamento esperado, falhas, recuperação e critérios de aceitação.
5. Atualizar documentação técnica na mesma PR da alteração correspondente.
