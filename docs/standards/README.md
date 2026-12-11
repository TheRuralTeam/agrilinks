# AgriLink — Normas oficiais de produto, design e engenharia

**Estado:** baseline documental v1.0. **Auditoria inicial:** 11-12-2026.  
**Repositório:** TheRuralTeam/agrilinks, branch main.  
**Supabase:** projeto AgriLink, ref oqcrfqtlfqwrxxmsjpaf, região sa-east-1.

> Esta documentação distingue factos observados, normas aprovadas e itens pendentes. Código no Git não prova execução em produção; migration no histórico remoto não prova paridade com o repositório; build verde não prova fluxo comercial correto.

## Documentos normativos

1. [Design System](DESIGN_SYSTEM.md)
2. [System Architecture](SYSTEM_ARCHITECTURE.md)
3. [Database Design](DATABASE_DESIGN.md)
4. [Security Architecture](SECURITY_ARCHITECTURE.md)
5. [Business Flows](BUSINESS_FLOWS.md)
6. [Engineering Standards](ENGINEERING_STANDARDS.md)
7. [Mobile Design Guidelines](MOBILE_DESIGN_GUIDELINES.md)

## Hierarquia de fontes de verdade

1. Comportamento comprovado em produção e contrato comercial aprovado.
2. Esquema remoto Supabase e migrations efetivamente aplicadas.
3. Código e configuração da branch alvo.
4. Manifesto de tokens e contratos versionados.
5. Esta documentação.
6. Propostas e exemplos ainda não aprovados.

Conflitos devem ser registados como inconsistências; nunca resolvidos por suposição.

## Baseline observada em 11-12-2026

- Repositório principal acessível: TheRuralTeam/agrilinks; branch default main.
- Web: React 18, TypeScript, Vite, Tailwind, Radix/shadcn, React Router, TanStack Query, Supabase JS e Vitest.
- Design foundation existente: design-system/tokens.json, tokens.css, components.md e implementation-status.md.
- Fonte do manifesto: Plus Jakarta Sans; verde primário #08803C; canvas #FAF8F3.
- Supabase: 159 tabelas em todos os schemas, 95 tabelas public, 249 migrations registadas, 26 Edge Functions ativas na leitura.
- As 95 tabelas public listadas indicaram RLS ativo. Isto não certifica policies seguras.
- Advisors reportou findings de segurança e performance descritos nos documentos Database e Security.

## Regras obrigatórias para qualquer alteração

Toda funcionalidade, correção, refactor, mudança de UI, migration, API, automação ou integração deve:
- reutilizar tokens e componentes existentes;
- preservar fluxos e contratos existentes salvo alteração aprovada;
- validar dados no cliente e servidor;
- verificar autenticação, autorização, RLS, RPCs e Storage;
- implementar estados loading, empty, success, error, disabled e offline quando aplicáveis;
- impedir duplicação de operações críticas com idempotência;
- manter auditoria de eventos sensíveis;
- incluir testes proporcionais ao risco;
- atualizar documentação afetada na mesma PR;
- declarar limitações, evidência, migration e rollback.

### Bloqueios de merge/release

Não integrar/publicar com vulnerabilidade crítica/alta sem mitigação aprovada, exposição indevida de dados, migration destrutiva não aprovada, quebra de fluxo comercial essencial, segredo no cliente, falha de checks obrigatórios ou ausência de rollback para mudança de risco elevado.

## Checklist obrigatório de Pull Request

- [ ] Objetivo, escopo, risco e comportamento anterior descritos.
- [ ] Tokens e componentes reutilizados; exceções justificadas.
- [ ] Desktop, tablet e mobile avaliados.
- [ ] Validação frontend e backend.
- [ ] RLS, permissões, RPCs e Edge Functions revistos.
- [ ] Migrations testadas em ambiente isolado.
- [ ] Testes automatizados e passos manuais descritos.
- [ ] Sem dados fictícios, segredos ou PII em logs/documentação.
- [ ] Documentação e inventários atualizados.
- [ ] Evidência de Preview/staging e rollback.
- [ ] Production release validada separadamente; não presumida pelo merge.

## Plano de consolidação

1. P0 Segurança: triagem de SECURITY DEFINER, password leak protection e policies permissivas.
2. P0 Integridade comercial: reconciliar checkout, encomendas, pagamentos, beneficiários e entregas.
3. P1 Design: reconciliar tokens e estilos efetivos, remover hardcodes por domínio.
4. P1 Dados: gerar snapshot completo de colunas, constraints, FKs, policies, views, triggers e RPCs.
5. P1 Mobile: auditar repositório móvel e confirmar paridade de fluxos.
6. P2 Operação: consolidar CI, proteção de branches, monitorização, backups e recuperação.

## Manutenção e governança

- Responsável funcional: Product Owner AgriLink.
- Responsável técnico: mantenedor do repositório principal.
- Atualizar em cada PR que altere contratos, tokens, schema, permissões ou fluxos; revisão geral trimestral.
- Versionamento documental: PATCH para clarificações; MINOR para normas compatíveis; MAJOR para mudança de contrato ou identidade.
- Cada atualização regista data, motivação, arquivos, evidência e plano de migração.
- Estados sem evidência permanecem pendentes.

## Limitações da auditoria inicial

Auditoria read-only e parcial: árvore main, package, tokens/adapters, inventários de diretórios, introspeção remota de tabelas/migrations/functions e findings Supabase. Não foram executados build, testes, consultas funcionais, análise integral de componentes/migrations, auditoria do repositório mobile ou testes em dispositivos. Diagramas marcados como alvo/parcial não são prova de implementação. Nenhuma migration, policy, configuração ou deploy foi alterado.
