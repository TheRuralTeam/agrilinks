# Contribuir para a AgriLink

Obrigado pelo interesse em melhorar a AgriLink. Este documento define o fluxo mínimo para propor alterações com segurança e rastreabilidade.

## Antes de começar

1. Consulte o [README](README.md), a documentação em `docs/` e as issues abertas.
2. Para alterações relevantes, abra uma issue ou descreva primeiro o problema e a solução proposta.
3. Confirme o âmbito: aplicação web, aplicação móvel, Supabase, integrações ou documentação.
4. Não inclua dados pessoais, credenciais, tokens, chaves, connection strings ou dados reais de compradores, fornecedores e motoristas.

## Fluxo de trabalho

1. Crie uma branch a partir de `main`, com um nome descritivo: `feat/`, `fix/`, `docs/`, `test/` ou `chore/`.
2. Faça alterações pequenas e focadas. Evite misturar refactors não relacionados com correcções funcionais.
3. Preserve os contratos existentes entre frontend, RPCs, Edge Functions e base de dados.
4. Adicione ou actualize testes para o comportamento alterado.
5. Actualize a documentação quando mudar comportamento, configuração, schema, permissões ou operação.
6. Abra um Pull Request com contexto, risco, evidências e plano de validação.

## Verificações locais

Execute as verificações aplicáveis antes de abrir o PR:

```bash
npm ci
npm run type-check:strict
npm run lint
npm test -- --run
npm run audit:migrations
npm run build
```

Nem todos os comandos são necessários para uma alteração exclusivamente documental. Nesse caso, indique explicitamente o que foi validado e o que não se aplica.

## Regras para alterações de base de dados

- Nunca edite uma migration que já tenha sido aplicada num ambiente partilhado; crie uma nova migration correctiva.
- Use nomes cronológicos únicos e confirme a ordem de dependências.
- Considere RLS, grants, permissões, concorrência, idempotência e rollback.
- Não assuma que uma migration é segura apenas porque compila.
- Não execute migrations em produção como parte de uma contribuição sem autorização operacional explícita.
- Não use dados financeiros ou pessoais reais em testes; prefira fixtures sintéticas e ambientes isolados.

## Regras para pagamentos e entregas

- Não trate comprovativos enviados pelo comprador como confirmação independente de crédito bancário.
- Não misture estados comerciais, financeiros e logísticos.
- Não liberte fundos apenas porque uma encomenda mudou de estado.
- Preserve trilhos de auditoria e operações idempotentes.
- Não faça testes com dinheiro real.

## Segurança e privacidade

Consulte [SECURITY.md](SECURITY.md) para reportar vulnerabilidades. Nunca publique detalhes exploráveis de uma vulnerabilidade ainda não corrigida numa issue pública.

## Critérios de qualidade do Pull Request

Um PR deve:

- Resolver um problema identificável e ter âmbito limitado.
- Explicar o comportamento anterior e o comportamento esperado.
- Incluir testes ou justificar por que não são aplicáveis.
- Identificar migrations, alterações de configuração e impactos de segurança.
- Distinguir claramente implementação, validação, deployment e confirmação em produção.
- Não afirmar que algo está pronto para produção sem evidência correspondente.

## Estilo de commits

Use mensagens curtas e descritivas, preferencialmente no formato Conventional Commits:

- `feat: add supplier order filter`
- `fix: prevent duplicate payment allocation`
- `test: cover driver acceptance limits`
- `docs: clarify production release process`

A equipa pode pedir alterações antes de aprovar ou integrar uma contribuição.