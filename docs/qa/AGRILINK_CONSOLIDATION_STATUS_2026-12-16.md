# AgriLink — consolidação técnica e gate de publicação
**Data:** 16 de Dezembro de 2026  
**Branch:** `fix/admin-finance-permissions-and-root-promotions-20261215`  
**PR:** [#139](https://github.com/TheRuralTeam/agrilinks/pull/139)  
**Último commit validado:** `89f789a5b210162fb2189e80c02de898a0e1ba24`

## Objectivo
Consolidar alterações de backend e frontend antes de qualquer publicação. Este trabalho não autoriza nem executa deployment na Vercel.

## Estado do backend Supabase

### Cartas de condução
As migrations `20261216002141_driver_license_document_review_workflow` e `20261216002201_harden_driver_license_review_rpc_only` estão aplicadas no projecto de produção.

Incluem paths privados frente/verso, revisão por RPC, histórico auditável, controlo de acesso e validação de documentos/validade. A produção foi inspeccionada: existem 5 registos de carta, todos pendentes, sem uploads de frente/verso; nenhuma aprovação automática foi feita.

O bucket `driver-vehicle-documents` foi confirmado privado, com limite de 10 MB e MIME permitidos PDF/JPEG/PNG/WEBP. O teste SQL de contrato foi executado também em produção sem alterar dados.

### P2P
As migrations relevantes estão aplicadas em produção:
- `20261215220235_split_p2p_onboarding_and_live_payment_gates` (ficheiro local alinhado com o ledger remoto);
- `20261215223249_enable_authenticated_p2p_with_verified_beneficiary_gate`;
- `20261216004036_separate_p2p_application_approval_from_kyc_activation`.

A revisão administrativa da candidatura não activa o operador nem representa KYC. A activação/reintegração exige o caso KYC mais recente verificado e conta bancária activa, independentemente verificada. As RPCs de aprovação/controlo estão disponíveis para authenticated e fechadas a anon.

Estado observado em produção: P2P manual e onboarding estão activos; 3 candidaturas permanecem pendentes, 0 aprovadas e 0 beneficiários activos. Nenhuma candidatura foi aprovada nem conta bancária alterada.

## Estado do frontend
- Perfil do motorista: recolha dos dados da carta e upload privado obrigatório da frente e verso, PDF/JPG/PNG/WEBP até 10 MB, substituição segura, links temporários e feedback de revisão.
- Administração: página `/admindashboard/motoristas/cartas`, protegida por `manage_users` ou Root Admin, com listagem, signed URLs, preview de imagens, aprovação/rejeição/reabertura via RPC e histórico com identidade do revisor.
- Administração P2P: diferencia aprovação da candidatura, KYC, verificação bancária e activação.
- Gestão de permissões Root/Super Root e delegação `manage_payments` integrada.
- Chat/presença actualizado conforme a PR.
- Tipos Supabase alinhados com os contratos utilizados; entradas opcionais enviam `undefined` em vez de `null` quando o PostgREST espera omissão.

## Validação concluída no commit indicado
- `npm ci`: passou.
- `npm audit --audit-level=low`: passou.
- Lint: passou.
- TypeScript strict: passou.
- Testes Vitest: passaram.
- Build de produção com chave VAPID de teste: passou.
- Testes SQL isolados do marketplace: passaram.
- Testes SQL de notificações de motoristas: passaram.
- Replay integral de todas as migrations numa base vazia: passou.
- Testes do replay P2P (gate fechado, separação aprovação/activação, recibos e histórico): passaram.
- Teste de contrato de revisão privada de cartas e Storage: passou.
- Testes SQL de contrato P2P e cartas executados em produção, somente leitura: passaram.

## Verificações manuais ainda necessárias
1. Um motorista autenticado deve carregar frente e verso reais; confirmar upload privado, leitura própria, substituição e submissão.
2. Um administrador autorizado deve abrir os dois documentos, aprovar/rejeitar e confirmar o histórico real.
3. Testar aprovação de uma candidatura P2P real sem activar operador; depois testar activação apenas com KYC mais recente verificado e conta bancária verificada. Não aprovar candidaturas reais nem activar beneficiários sem evidência e autorização operacional.

Estas acções exigem contas de teste e documentos válidos; não foram simuladas com dados reais de utilizadores.

## Regra de publicação
A PR permanece aberta e não foi mergeada. O check Vercel continua bloqueado pelo limite de deployments. **Não foi iniciado qualquer deployment.** Não fazer merge/publicação que possa desencadear deployment automático sem autorização expressa posterior do utilizador.

## Continuação da consolidação — 16/12/2026

- Branch de trabalho `feat/unified-commerce-experience-20261216` actualizada com configurações, gestão de carta, avaliações, reputação, partilha, métricas, publicidade e gates GPS.
- Aplicadas em produção as migrations 16/12 até `20261216111244`; o ledger e a branch foram comparados: 22 versões no branch e 22 no ledger, sem versões em falta ou excedentes.
- SQL tests executados sem excepções: avaliações comerciais, ciclo GPS, autorização de analytics e controlos de anúncios.
- O perfil público deixou de apresentar a carta de condução e dados bancários/recibos; estes últimos estão em `/configuracoes`.
- A página pública do produto e o modal de compras estão ligados aos eventos de visita, clique, conversão e avaliação, com as limitações de atribuição documentadas.
- A interface de gestão de publicidade está em `/admindashboard/publicidade`; campanhas novas ficam pausadas por defeito.
- Não foram executados testes de frontend/build/E2E nesta sessão. Nenhuma alteração é declarada como validada por compilação.
- Não foi aberta PR nem feito merge da branch de consolidação. Não foi iniciado deploy deliberado na Vercel.
