# AgriLink — produção: aplicação consolidada de frete

**Data:** 15-12-2026  
**Supabase:** `oqcrfqtlfqwrxxmsjpaf`  
**Base de código:** `main` em `50da5242e2ddd4c5c3fb22b32a484b870000cee5`, acrescida do commit de correcção de grants desta entrega.

## Alterações aplicadas no Supabase

As seguintes migrations foram aplicadas em sequência e sem erro reportado:

1. `20261215160000_hide_freight_qr_token_from_table_reads` — remove leitura directa do token QR e disponibiliza RPC autenticada por ID.
2. `20261215170000_add_supplier_handover_evidence_and_location_batch` — cria evidência privada de entrega do fornecedor, confirmação do motorista e sincronização GPS offline idempotente.
3. `20261215180000_harden_freight_status_transition` — reforça as transições de estado e impede início do trânsito sem evidência e confirmação do motorista.
4. `20261215190000_grant_freight_accepted_at_for_admin_queries` — concede a coluna `accepted_at` ao papel authenticated, necessária à consulta do painel de operações; as políticas RLS continuam a controlar as linhas.

## Verificações pós-aplicação

- QR token sem privilégio de leitura directa por `anon` e `authenticated`.
- Colunas operacionais explicitamente concedidas; `accepted_at` validado após correcção.
- RPCs de QR, handover, confirmação do motorista, GPS batch e avanço de estado: execução concedida a `authenticated`, não a `anon`.
- Trigger de protecção da transição para `in_transit` presente.
- Bucket `freight-handover-evidence` privado, com limite de 8 MiB e tipos de imagem permitidos.
- Backfill de `captured_at` e `received_at` sem valores nulos na tabela de histórico.

## Limites que continuam explícitos

Esta aplicação de schema não equivale a certificação E2E nem a publicação web. Continuam por fechar: acesso autorizado à equipa Vercel para consultar/publicar o projecto, credencial válida no secret do workflow GitHub Actions, testes reais multi-conta de handover/GPS/Storage, regularização documental do destinatário bancário central e reconciliação documental das divergências de stock. Não activar pagamentos nem corrigir stock por estimativa.

## Regra de release

Não declarar a release completa até a build de produção da Vercel estar READY, a versão web estar a servir os RPCs novos e os testes E2E por papéis estarem aprovados. Manter pagamentos institucionais bloqueados até à validação bancária independente.
