# Estratégia de testes de engenharia

## Objectivo

Definir uma pirâmide de testes verificável para a aplicação web AgriLink, serviços, Edge Functions e PostgreSQL. Este documento descreve a estratégia; não declara que os cenários já estão implementados ou aprovados.

## Camadas

| Camada | O que prova | Evidência esperada |
|---|---|---|
| Estático | tipos, lint, padrões e design tokens | logs de CI |
| Unitário | regras puras e transições de domínio | testes determinísticos |
| Integração | contratos entre serviços, RPCs e persistência | fixtures isoladas |
| Base de dados | migrations, constraints, grants, RLS e concorrência | replay completo + testes SQL |
| E2E | jornada real entre perfis e interfaces | relatório por cenário |
| Produção | disponibilidade e comportamento publicado | smoke tests autorizados |

## Comandos existentes

Executar no ambiente de desenvolvimento do repositório:

```bash
npm ci
npm run design:check
npm run type-check:strict
npm run lint
npm test -- --run
npm run audit:migrations
npm run build
```

A CI também executa verificações Deno e um teste PostgreSQL isolado para a fila de email. Consultar `.github/workflows/ci.yml` para a lista efectiva de comandos.

## Regras de teste

- Usar fixtures sintéticas e identificadores determinísticos.
- Não usar contas, documentos, coordenadas, comprovativos ou transacções reais.
- Não depender da ordem dos testes nem de estado partilhado entre casos.
- Testar sucesso, rejeição, timeout, retry, duplicação, concorrência e recuperação.
- Testar autorização no servidor com utilizadores permitidos e negados.
- Confirmar que retries não duplicam pagamentos, alocações, notificações ou eventos.
- Não transformar um teste bloqueado por falta de schema/segredo em teste ignorado silenciosamente.
- Distinguir resultado **PASS**, **FAIL**, **BLOCKED** e **NOT APPLICABLE**.

## Matriz mínima de autorização

| Perfil | Cenários positivos | Cenários negativos |
|---|---|---|
| Anónimo | conteúdo explicitamente público | dados privados e operações autenticadas |
| Comprador | próprios pedidos e entregas | pedidos de outro comprador |
| Fornecedor | produtos e pré-compras próprias | dados de outro fornecedor |
| Motorista | cargas atribuídas e dados necessários | cargas não atribuídas |
| Admin operacional | operações concedidas | funções financeiras sem permissão |
| Admin financeiro | tarefas financeiras autorizadas | administração global não concedida |
| Root Admin | operações definidas pela política | bypass não auditado |

A matriz é um plano de QA, não uma afirmação sobre o estado actual das policies.

## Invariantes financeiras

1. Comprovativo submetido pelo comprador não prova crédito bancário.
2. Apenas confirmação independente e autorizada pode marcar crédito como recebido.
3. O snapshot da intenção deve permanecer reconciliável mesmo após alterações de configuração.
4. Uma operação repetida não pode criar alocações duplicadas.
5. Fundos só ficam elegíveis para liquidação quando os gates logísticos e financeiros definidos forem satisfeitos.
6. Falha ou expiração não pode ser revertida para sucesso por retry.

## Invariantes logísticas

1. Aceitação da carga não significa recolha.
2. Tracking activo exige evento autorizado de recolha.
3. Posição GPS antiga deve ser identificada como desactualizada.
4. Comprador e motorista só acedem às entregas relacionadas.
5. Entrega concluída/cancelada encerra a recepção de novos pontos de tracking activo.

## Critério para replay de base de dados

Um replay só passa quando:

- começa num PostgreSQL realmente vazio ou num snapshot completo, explicitamente identificado;
- aplica migrations na ordem oficial, sem criar tabelas manualmente para contornar dependências;
- termina sem erro e com ledger coerente;
- executa fixtures SQL e verificações de grants/RLS;
- pode ser repetido a partir do mesmo baseline com o mesmo resultado.

Se o histórico versionado não contiver o schema base necessário (por exemplo, dependência de `public.pre_orders` sem criação anterior), o resultado é **BLOCKED** e deve ser corrigido na origem do histórico. Não se deve fabricar um baseline parcial e declará-lo replay completo.

## Evidência de execução

Para cada execução guardar: commit SHA, workflow/run, baseline do banco, versão PostgreSQL, comandos, resultados, logs sanitizados e responsável. Não incluir segredos ou dados pessoais.
