# AgriLink — consolidação técnica e gate de publicação
**Data:** 16 de Dezembro de 2026  
**Branch:** `fix/admin-finance-permissions-and-root-promotions-20261215`  
**PR:** [#139](https://github.com/TheRuralTeam/agrilinks/pull/139)

## Objectivo
Consolidar alterações de backend e frontend antes de qualquer publicação. Este trabalho não autoriza nem executa deployment na Vercel.

## Estado do backend Supabase

### Cartas de condução
As migrations `20261216002141_driver_license_document_review_workflow` e `20261216002201_harden_driver_license_review_rpc_only` estão aplicadas no projecto de produção.

Incluem paths privados frente/verso, revisão por RPC, histórico imutável de decisões, controlo de acesso e validação de documentos/validade. A produção foi inspeccionada: existem 5 registos de carta, todos pendentes, sem uploads de frente/verso; nenhuma aprovação automática foi feita.

### P2P
A migration `20261216004036_separate_p2p_application_approval_from_kyc_activation` foi aplicada em produção. A versão foi alinhada com o timestamp registado no ledger Supabase.

A revisão administrativa da candidatura não activa o operador nem representa KYC. A activação/reintegração exige o caso KYC mais recente verificado e conta bancária activa com verificação independente. Os privilégios foram inspeccionados: authenticated pode invocar as RPCs protegidas; anon não pode.

Após aplicação: 3 candidaturas permanecem pendentes; 0 beneficiários activos. Nenhuma candidatura foi aprovada nem conta bancária alterada.

## Estado do frontend
- Nova página administrativa de revisão de cartas em `/admindashboard/motoristas/cartas`.
- Rota protegida por `manage_users` ou Root Admin e entrada no menu administrativo.
- Listagem, dados do motorista, links temporários privados, preview de imagens, aprovação/rejeição/reabertura por RPC e histórico.
- O frontend usa os tipos Supabase gerados a partir do schema de produção.
- O painel P2P diferencia aprovação da candidatura, KYC e validação bancária.
- A área administrativa e o chat incluem as alterações descritas na PR #139.

## Validação conhecida
- Replay limpo das migrations passou em execução anterior à última correcção de lockfile.
- Testes SQL isolados do marketplace passaram em execução anterior à última correcção de lockfile.
- CI falhou em `npm ci` com `Missing: semver@5.7.3 from lock file`. Foram ajustados os overrides e o lockfile, mas ainda falta confirmação de uma instalação limpa com npm 10.9.9 e auditoria npm sem vulnerabilidades.
- A última alteração de frontend/types ainda precisa de confirmação de lint, TypeScript strict, testes e build.
- Upload autenticado real de carta e revisão por conta administrativa real ainda não foram exercitados; requerem contas e documentos de teste apropriados.

## Bloqueios e próximos passos
1. Regenerar o `package-lock.json` com npm 10.9.9 num ambiente com acesso ao registry e validar `npm ci`.
2. Confirmar `npm audit --audit-level=low`, lint, TypeScript strict, testes e build no HEAD final.
3. Confirmar replay limpo no HEAD final e ausência de divergências entre ledger local e produção.
4. Fazer teste autenticado de upload e leitura privada da frente/verso da carta, seguido de revisão administrativa com histórico.
5. Rever o fluxo P2P em teste controlado sem aprovar candidaturas reais nem activar beneficiários sem KYC e conta bancária verificados.
6. Confirmar todos os restantes testes de integração no HEAD final.

## Regra de publicação
**Não fazer merge nem deployment enquanto existirem falhas de CI ou validações pendentes.** Não iniciar deployment na Vercel sem autorização expressa posterior do utilizador.