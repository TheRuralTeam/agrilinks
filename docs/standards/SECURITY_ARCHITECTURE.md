# AgriLink — Security Architecture

## 1. Modelo de confiança

Browser, app, parâmetros URL, inputs, uploads, webhooks e mensagens externas são não confiáveis. Backend/database são autoridades para identidade, permissões, stock, preço, transição de estado e liquidação.

## 2. Identidade e autorização

- Supabase Auth gere identidade e sessão.
- Claims de autorização devem vir de fonte controlada pelo servidor; não usar user_metadata editável pelo utilizador.
- RLS em schemas expostos; policies combinam role com ownership/tenant/permission.
- UPDATE exige SELECT policy e USING + WITH CHECK.
- SECURITY DEFINER só quando indispensável, com search_path fixo, validação explícita de auth.uid/role e EXECUTE mínimo.
- Views devem ser avaliadas para security_invoker ou grants restritos.
- Storage requer policies separadas para leitura, escrita, substituição e remoção.

## 3. Segredos e dados pessoais

Nunca expor service_role/secret keys, tokens PSP, credenciais SMTP ou chaves privadas em clientes. Usar secrets server-side. Não colocar BI, email, telefone, GPS privado, comprovativos ou dados bancários em logs públicos. Uploads exigem allowlist MIME/extensão/tamanho e validação do conteúdo. Downloads privados usam URLs assinadas e expiração.

## 4. Findings read-only Supabase (11-12-2026)

Advisors completou checks de security, performance e health. Findings:

| Finding | Severidade | Quantidade |
|---|---:|---:|
| Public Can Execute SECURITY DEFINER Function | Warning | 3 |
| Leaked Password Protection Disabled | Warning | 1 |
| Auth RLS Initialization Plan | Warning | 137 |
| Signed-In Users Can Execute SECURITY DEFINER Function | Warning | 129 |
| Extension in Public (pg_net) | Warning | 1 |
| Multiple Permissive Policies | Warning | 184 |
| Auth DB Connection Strategy | Info | 1 |
| RLS Enabled No Policy | Info | 31 |
| Unindexed foreign keys | Info | 77 |
| Unused Index | Info | 70 |

Exemplos anon SECURITY DEFINER: get_current_legal_documents(), submit_public_contact(...), validate_agent_code(...). Exemplos authenticated incluem accept_freight_load(...), accept_legal_document(...), accept_p2p_match(...), accept_sourcing_supplier_quote(...) e admin_accept_pre_order_with_freight(...). Um finding não prova exploração; é necessário rever código, grants, impacto e intenção.

## 5. Remediação

1. Exportar findings completos com ID, recurso, role, grant, policy e owner.
2. Rever todas as 132 ocorrências SECURITY DEFINER, search_path, auth.uid, autorização, parâmetros, efeitos e grants.
3. Revogar EXECUTE excessivo sem quebrar chamadas legítimas.
4. Ativar leaked password protection e testar UX de registo/login.
5. Rever policies permissivas e a semântica OR; executar testes negativos por perfil.
6. Otimizar chamadas auth nas policies em lotes e medir.
7. Avaliar migração de pg_net e índices em janela controlada.
8. Reexecutar Advisors e testes de acesso positivo/negativo.

## 6. Segurança financeira

Comprovativo do comprador não confirma crédito. Separar submissor e revisor. Congelar snapshot de conta/beneficiário/valor/moeda/referência. Idempotência em webhooks, confirmação, alocação, estorno e payout. Não ativar escrow/custódia ou conta sem prova institucional, autorização e validação jurídica/operacional. Ledger append-only.

## 7. Incidentes

Definir severidade, contenção, rotação de secrets, revogação de sessões, preservação de evidências, recuperação e comunicação. Nunca inserir credenciais em issues, commits ou logs.
