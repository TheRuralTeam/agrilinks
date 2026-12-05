# Reconciliação detalhada do histórico de migrações — 2026-12-05

**Estado:** auditoria read-only concluída; sem alterações na base de dados de produção.  
**Projecto Supabase:** `oqcrfqtlfqwrxxmsjpaf`  
**Repositório:** `TheRuralTeam/agrilinks`  
**Branch auditado:** `refactor/database-state-isolation-20261204`  
**Commit de referência da árvore:** `13aa81c39d04e5240beaddf058781594232cb686`  
**Árvore Git:** completa, sem truncagem.

## 1. Inventário confirmado

| Elemento | Quantidade |
|---|---:|
| Ficheiros SQL locais em `supabase/migrations` | **279** |
| Versões no ledger remoto `supabase_migrations.schema_migrations` | **242** |
| Versões com ficheiro local de igual versão | **138** |
| Dessas 138, conteúdo SQL equivalente | **121** |
| Dessas 138, conteúdo divergente | **17** |
| Versões remotas sem ficheiro local de igual versão | **104** |
| Migrações locais sem versão correspondente no ledger remoto | **141** |
| Aliases locais/remotos confirmados por conteúdo SQL exacto | **37** |
| Versões remotas ainda sem ficheiro local/alias exacto | **67** |
| Migrações locais ainda sem correspondência remota exacta | **104** |

A contagem de 17 divergências foi confirmada por comparação dos 18 pares anteriormente suspeitos: `20261014091045` é equivalente e **não** pertence ao conjunto divergente. O conjunto real contém 17 versões.

## 2. Método de comparação

- A lista local foi obtida da árvore Git recursiva do commit indicado, sem truncagem.
- O ledger remoto foi lido directamente, sem escrita, incluindo as versões e as instruções SQL registadas.
- Para comparação, comentários e espaços fora de literais foram ignorados; literais, identificadores entre aspas e corpos dollar-quoted foram preservados.
- Uma correspondência exacta de conteúdo não prova, por si só, que uma migração é um alias histórico oficial: confirma apenas que o SQL é equivalente. A relação abaixo deve ser usada como mapa de reconciliação, não como instrução para alterar o ledger.
- Não foram fabricadas instruções SQL para versões sem ficheiro.

## 2.1 Semântica das ferramentas oficiais Supabase

A documentação oficial confirma que `supabase migration list` compara **apenas timestamps**, não conteúdo SQL. Por isso, o output de `migration list` não é suficiente para resolver aliases nem divergências de conteúdo. A documentação de `migration repair` confirma que marcar uma versão como `applied` insere um registo remoto e marcar como `reverted` remove um registo; logo, essa operação altera o ledger e não deve ser usada como mecanismo de sincronização automática neste caso.

O `supabase db dump` por omissão não inclui dados nem roles personalizadas e exclui schemas geridos pelo Supabase (como `auth` e `storage`) e schemas de extensões. O ensaio de upgrade tem, portanto, de documentar separadamente os objectos geridos/customizados de que a aplicação depende; um dump público/default não deve ser tratado como cópia integral de todos os componentes da plataforma.

Referências:
- [Supabase — List local and remote migrations](https://supabase.com/docs/reference/cli/supabase-migration-list)
- [Supabase — Repair the migration history table](https://supabase.com/docs/reference/cli/supabase-migration-repair)
- [Supabase — Database dump](https://supabase.com/docs/reference/cli/supabase-db-dump)
- [Supabase — Local development workflow](https://supabase.com/docs/guides/local-development/cli-workflows)

## 3. Aliases exactos confirmados

O ficheiro local tem a versão à esquerda; o ledger remoto tem a versão à direita.

| Versão no ficheiro local | Versão no ledger remoto | Evidência |
|---|---|---|
| `20251024101318` | `20251024101313` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20251102025757` | `20251102025755` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20251102030041` | `20251102030039` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20251104003630` | `20251104003627` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20251105095640` | `20251105095637` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20251105095752` | `20251105095750` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20251106114356` | `20251106114353` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20251106114441` | `20251106114439` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20251106120620` | `20251106120618` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20251106120746` | `20251106120745` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20251201133834` | `20251201133832` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20251203044748` | `20251203044744` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20251203050455` | `20251203050453` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20251204113037` | `20251204113035` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20251215032037` | `20251215032034` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20251215033201` | `20251215033158` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20251215113901` | `20251215113859` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20251217002633` | `20251217002631` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20251219153922` | `20251219153920` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20251227193540` | `20251227193538` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20251228232819` | `20251228232816` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20251228234252` | `20251228234250` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20251229073900` | `20251229073857` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20251229090629` | `20251229090627` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20260105145934` | `20260105145932` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20260105150030` | `20260105150028` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20260105163450` | `20260105163448` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20260120143710` | `20260120143707` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20260207115921` | `20260207115918` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20260207230007` | `20260207230004` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20260503055605` | `20260503055602` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20260504005147` | `20260504005144` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20260506022844` | `20260506022840` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20260917200000` | `20260806004552` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20261007091000` | `20261007080314` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20261008144000` | `20261008102520` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |
| `20261008145000` | `20261008102609` | Exactamente igual após tokenização SQL, ignorando comentários e espaços fora de literais |

**Total: 37 pares.** Não executar `migration repair` para estes pares sem uma decisão formal sobre a história canónica. O facto de o conteúdo coincidir não autoriza a marcar versões como aplicadas ou a apagar registos.

## 4. Divergências nas mesmas versões

| Versão | Diferença observada |
|---|---|
| `20260917170000` | Diferença de delimitador final (`;`); sem diferença SQL funcional observada. |
| `20260917173000` | Diferença de delimitador final (`;`); sem diferença SQL funcional observada. |
| `20260927090000` | O ficheiro local inclui `wallet_topup` na definição/validação do propósito; a versão guardada no ledger não contém esse elemento. Exige decisão de compatibilidade. |
| `20260928100000` | Diferença de delimitador final (`;`); sem diferença SQL funcional observada. |
| `20260928130000` | Diferença de delimitador final (`;`); sem diferença SQL funcional observada. |
| `20261003000000` | Diferença CRLF/LF dentro de corpo dollar-quoted; o texto SQL é equivalente após normalizar fins de linha. |
| `20261004120000` | O ledger remoto contém a constraint `pre_orders_destination_coordinates_pair` e a política de leitura de `freight_load_location_history`; o ficheiro local não contém os mesmos blocos. |
| `20261005100000` | Conteúdo divergente na criação de constraints CHECK de freight_loads; o ledger remoto e o ficheiro local não têm a mesma sequência/blocos. |
| `20261006222118` | O ledger remoto contém REVOKE/GRANT explícitos para `create_marketplace_pre_order`; o ficheiro local representa a operação por um bloco DO condicional diferente. |
| `20261007075439` | O ledger remoto contém revogações ACL para tabelas internas e permissões de freight_pricing_settings; o ficheiro local usa um bloco DO condicional diferente. |
| `20261009120808` | O ficheiro local inclui criação de segredo Vault e alteração do comando cron; esses blocos não aparecem no SQL registado no ledger remoto. |
| `20261014090931` | O ficheiro local remove `public.accept_freight_load(uuid)` antes de recriar a função com retorno UUID. A consulta read-only à produção encontrou apenas a assinatura de três argumentos (`p_freight_load_id`, `p_vehicle_id`, `p_driver_commitment_confirmed`) e zero dependências normais/automáticas da função; assim, o DROP condicional seria actualmente um no-op em produção. Continua a ser uma diferença relevante para replay de uma baseline local antiga, não uma instrução para executar no remoto. |
| `20261101010028` | O ficheiro local inclui BEGIN/COMMIT; o ledger armazena as instruções sem os delimitadores transaccionais externos. Diferença de representação. |
| `20261125082808` | O ledger remoto contém também a função `create_authorized_recipient_payment_intent`, ausente no ficheiro local dessa versão. |
| `20261125085228` | O ledger remoto contém definições de `cancel_pre_order` e `get_public_user_profile`, ausentes no ficheiro local dessa versão. |
| `20261202161442` | Diferença de qualificação de `delivered_at` no corpo da função; as duas referências apontam para a mesma coluna no contexto observado, mas deve manter-se documentada. |
| `20261202223938` | O ficheiro local usa DROP/REVOKE/GRANT, enquanto o ledger remoto regista CREATE OR REPLACE; diferença de ciclo de vida e ACL da função. |

### 4.1 Divergências com potencial impacto funcional ou de segurança

As seguintes versões exigem revisão SQL objecto a objecto antes de qualquer actualização:

- `20260927090000`: propósito `wallet_topup` aparece no ficheiro local, mas não no conteúdo remoto registado.
- `20261004120000` e `20261005100000`: constraints e política de leitura de logística não coincidem entre o ficheiro e o ledger.
- `20261006222118` e `20261007075439`: instruções de ACL diferem entre o wrapper condicional local e as instruções explícitas remotas.
- `20261009120808`: o ficheiro local inclui criação de segredo Vault e alteração de cron que não aparecem no ledger.
- `20261014090931`: existe um DROP adicional local.
- `20261125082808` e `20261125085228`: o ledger remoto contém funções adicionais que não constam dos ficheiros locais dessas versões.
- `20261202223938`: o ciclo de vida e as permissões da função diferem entre DROP/REVOKE/GRANT e CREATE OR REPLACE.

As diferenças de delimitadores, fins de linha e wrappers transaccionais não devem ser tratadas como migrações funcionais distintas sem outra evidência.

## 5. Versões remotas sem ficheiro local de igual versão nem alias exacto

Total: **67**.

`20251022110852`, `20251022113559`, `20251024093516`, `20251105095441`, `20251105095532`, `20251107143259`, `20251107143417`, `20251107152454`, `20251108042130`, `20251108042733`, `20251108183144`, `20251112093255`, `20251112093333`, `20251112124923`, `20251113233038`, `20251113233739`, `20251114115939`, `20251114120307`, `20251203044839`, `20251210131753`, `20251229091710`, `20251229092139`, `20251229092943`, `20260105163205`, `20260410010425`, `20260410010504`, `20260412235841`, `20260806004640`, `20260919000000`, `20261003010000`, `20261003020000`, `20261003130000`, `20261003140000`, `20261004130000`, `20261006100000`, `20261006221756`, `20261006222808`, `20261006230818`, `20261007110108`, `20261007110149`, `20261007195919`, `20261007195932`, `20261007200042`, `20261007200933`, `20261007200939`, `20261007220252`, `20261007220347`, `20261008101546`, `20261008102346`, `20261008125355`, `20261008183535`, `20261008183545`, `20261008183558`, `20261008183644`, `20261008183932`, `20261008183946`, `20261008184325`, `20261008184409`, `20261008185236`, `20261008185942`, `20261008190006`, `20261008203450`, `20261019214825`, `20261121051455`, `20261121051847`, `20261126160209`, `20261130141204`

Estas versões continuam sem fonte SQL local exacta. Devem ser investigadas por ordem cronológica, histórico Git, backups/exportações anteriores e estado actual dos objectos. Não reconstruir SQL a partir de nomes, nem criar ficheiros artificiais com o mesmo timestamp.

## 6. Migrações locais sem versão remota nem alias exacto

Total: **104**.

O último timestamp remoto é `20261203195752`. Os 104 ficheiros sem correspondência dividem-se em:
- **95** com timestamp igual ou anterior ao último registo remoto: histórico local por classificar (baselines, renomeações, consolidações ou alterações ainda não aplicadas).
- **9** posteriores ao último registo remoto: alterações forward-only ainda não registadas no ledger remoto:
  - `20261204100000_p2p_beneficiary_controls_and_audit.sql`
  - `20261204110000_secure_legacy_freight_handover_rpc.sql`
  - `20261204120000_fix_ambiguous_delivered_at_in_freight_status_rpc.sql`
  - `20261204130000_harden_email_verification_truth_source.sql`
  - `20261204150000_separate_financial_release_and_commercial_completion.sql`
  - `20261204170000_admin_archive_p2p_beneficiary_accounts.sql`
  - `20261204170100_p2p_archived_account_selection_guards.sql`
  - `20261205100000_harden_marketplace_security_definer_search_paths.sql`
  - `20261205100100_secure_marketplace_release_and_payout_bank_details.sql`

A ausência destas nove versões no ledger é confirmada. Não se deve assumir que todas são seguras para aplicação apenas por serem posteriores ao último timestamp; o estado real e as dependências devem ser verificados individualmente.

`20250922091452` — `supabase/migrations/20250922091452_16c628a3-e18c-4684-9273-055baf67c8be.sql`
`20250922091531` — `supabase/migrations/20250922091531_8c017999-6d0a-48c8-ab34-c3f02fffb7ea.sql`
`20250924052136` — `supabase/migrations/20250924052136_13473fd4-3799-43e3-8645-3feb99145340.sql`
`20251009112207` — `supabase/migrations/20251009112207_54495d02-f8cd-4421-8469-0aa673e76112.sql`
`20251020095818` — `supabase/migrations/20251020095818_c88140e1-b556-4f58-b4b9-1a906ba1f9c5.sql`
`20251105095443` — `supabase/migrations/20251105095443_0df193fb-c1c6-4850-af5b-7342069ba0ac.sql`
`20251105095534` — `supabase/migrations/20251105095534_abe88fbf-55ad-4425-8b5b-503924ed0268.sql`
`20251105095639` — `supabase/migrations/20251105095639_pre_orders_baseline.sql`
`20251106120747` — `supabase/migrations/20251106120747_users_user_type_enum_column.sql`
`20251201133833` — `supabase/migrations/20251201133833_push_subscriptions_baseline.sql`
`20251203044747` — `supabase/migrations/20251203044747_notifications_baseline.sql`
`20251203044841` — `supabase/migrations/20251203044841_25deee48-33dd-4cf2-bfb3-6d08f06a0f0b.sql`
`20251215032036` — `supabase/migrations/20251215032036_conversations_baseline.sql`
`20251219150000` — `supabase/migrations/20251219150000_fix_handle_new_user_cast.sql`
`20251229092946` — `supabase/migrations/20251229092946_super_root_schema_only.sql`
`20260904000000` — `supabase/migrations/20260904000000_public_views_neutral_policy.sql`
`20260904010000` — `supabase/migrations/20260904010000_auth_signup_login_hardening.sql`
`20260917210000` — `supabase/migrations/20260917210000_harden_signup_trigger_inputs.sql`
`20260918000000` — `supabase/migrations/20260918000000_email_outbox.sql`
`20260918010000` — `supabase/migrations/20260918010000_route_pre_order_emails.sql`
`20260918015000` — `supabase/migrations/20260918015000_freight_loads_baseline.sql`
`20260918020000` — `supabase/migrations/20260918020000_route_logistics_emails.sql`
`20261005090000` — `supabase/migrations/20261005090000_agrilink_ads.sql`
`20261006180000` — `supabase/migrations/20261006180000_shared_function_baseline.sql`
`20261006190000` — `supabase/migrations/20261006190000_send_message_rpcs_baseline.sql`
`20261007000000` — `supabase/migrations/20261007000000_marketplace_checkout_and_payment_settlement.sql`
`20261007003000` — `supabase/migrations/20261007003000_marketplace_checkout_wallet_decoupling_and_delivery_guard.sql`
`20261007010000` — `supabase/migrations/20261007010000_fix_marketplace_pre_order_schema.sql`
`20261007023000` — `supabase/migrations/20261007023000_fix_pre_order_stock_consistency.sql`
`20261007030000` — `supabase/migrations/20261007030000_pre_order_resilient_stock_and_sales_history.sql`
`20261007074000` — `supabase/migrations/20261007074000_public_contact_submission_baseline.sql`
`20261007075043` — `supabase/migrations/20261007075043_restore_messaging_trigger_helpers.sql`
`20261007075044` — `supabase/migrations/20261007075044_restore_touch_updated_at_function.sql`
`20261007075450` — `supabase/migrations/20261007075450_fechar_tabelas_internas_para_clientes.sql`
`20261007080000` — `supabase/migrations/20261007080000_action_time_identity_capture.sql`
`20261007100000` — `supabase/migrations/20261007100000_public_contact_submission.sql`
`20261007103000` — `supabase/migrations/20261007103000_notification_push_queue.sql`
`20261007105000` — `supabase/migrations/20261007105000_restore_identity_guard_function.sql`
`20261007110000` — `supabase/migrations/20261007110000_identity_gates_for_legal_operations.sql`
`20261007113000` — `supabase/migrations/20261007113000_admin_ficha_delete_rpc.sql`
`20261007210000` — `supabase/migrations/20261007210000_corrigir_pre_order_checkout_e_stock.sql`
`20261008073000` — `supabase/migrations/20261008073000_harden_pre_order_response_lifecycle.sql`
`20261008110000` — `supabase/migrations/20261008110000_add_authorized_payment_recipients.sql`
`20261008124444` — `supabase/migrations/20261008124444_restore_api_rate_limit_function.sql`
`20261008130000` — `supabase/migrations/20261008130000_restore_p2p_marketplace_schema_baseline.sql`
`20261008131000` — `supabase/migrations/20261008131000_add_p2p_workflow_functions.sql`
`20261008140000` — `supabase/migrations/20261008140000_integrar_pagamento_p2p_ao_fluxo_de_pedidos.sql`
`20261008143000` — `supabase/migrations/20261008143000_p2p_transaction_history_and_receipts.sql`
`20261008150000` — `supabase/migrations/20261008150000_criar_historico_transacional_e_comprovante_pedido.sql`
`20261008173000` — `supabase/migrations/20261008173000_install_admin_ads_and_dashboard.sql`
`20261008182000` — `supabase/migrations/20261008182000_green_points.sql`
`20261008203000` — `supabase/migrations/20261008203000_corrigir_rpc_tipo_utilizador_admin.sql`
`20261008204500` — `supabase/migrations/20261008204500_exigir_pagamento_antes_de_concluir_frete.sql`
`20261008211000` — `supabase/migrations/20261008211000_restringir_escrita_direta_freight_loads.sql`
`20261008213000` — `supabase/migrations/20261008213000_fechar_escrita_direta_pre_orders.sql`
`20261008215000` — `supabase/migrations/20261008215000_restringir_purgador_lixeira_pedidos.sql`
`20261009200000` — `supabase/migrations/20261009200000_chat_messages_rls_restrictive.sql`
`20261009203000` — `supabase/migrations/20261009203000_chat_presence_private_channels.sql`
`20261010100000` — `supabase/migrations/20261010100000_qa_validar_formato_uuid_presenca_chat.sql`
`20261010120000` — `supabase/migrations/20261010120000_qa_restringir_permissoes_anonimas.sql`
`20261012130000` — `supabase/migrations/20261012130000_green_point_product_images.sql`
`20261012134000` — `supabase/migrations/20261012134000_profile_cover_images.sql`
`20261012142800` — `supabase/migrations/20261012142800_ads_advertiser_name.sql`
`20261012143600` — `supabase/migrations/20261012143600_user_connections.sql`
`20261012145000` — `supabase/migrations/20261012145000_public_user_connection_summaries.sql`
`20261012150000` — `supabase/migrations/20261012150000_freight_tracking_locations_and_rpc.sql`
`20261012173000` — `supabase/migrations/20261012173000_product_processing_and_units.sql`
`20261012174000` — `supabase/migrations/20261012174000_green_point_map_locations.sql`
`20261015211500` — `supabase/migrations/20261015211500_restore_legacy_freight_rpc_signatures.sql`
`20261119120000` — `supabase/migrations/20261119120000_email_outbox_scrub_one_time_secrets.sql`
`20261122190000` — `supabase/migrations/20261122190000_secure_email_otp_consumption.sql`
`20261122215100` — `supabase/migrations/20261122215100_allow_public_market_price_policy_helper.sql`
`20261123000000` — `supabase/migrations/20261123000000_add_sale_unit_to_public_products_view.sql`
`20261123093000` — `supabase/migrations/20261123093000_public_guest_marketplace_access.sql`
`20261123120000` — `supabase/migrations/20261123120000_purchase_delivery_evidence.sql`
`20261123160000` — `supabase/migrations/20261123160000_marketplace_payment_allocations_and_release.sql`
`20261124090000` — `supabase/migrations/20261124090000_notify_product_comments.sql`
`20261124120000` — `supabase/migrations/20261124120000_enable_recipient_notifications.sql`
`20261124170000` — `supabase/migrations/20261124170000_fanout_freight_quote_notifications.sql`
`20261124180000` — `supabase/migrations/20261124180000_three_party_freight_negotiation.sql`
`20261124190000` — `supabase/migrations/20261124190000_supplier_driver_commissions.sql`
`20261124200000` — `supabase/migrations/20261124200000_marketplace_commissions.sql`
`20261124210000` — `supabase/migrations/20261124210000_admin_finance_access_control.sql`
`20261129231651` — `supabase/migrations/20261129231651_add_manage_payments_permission.sql`
`20261130010000` — `supabase/migrations/20261130010000_secure_payment_admin_and_institutions.sql`
`20261130100000` — `supabase/migrations/20261130100000_financial_p0_reconciliation_and_snapshot.sql`
`20261130110000` — `supabase/migrations/20261130110000_restrict_freight_load_visibility.sql`
`20261201120000` — `supabase/migrations/20261201120000_p2p_manual_bank_transfer_controls.sql`
`20261201221800` — `supabase/migrations/20261201221800_p2p_fund_origin_trace.sql`
`20261201224000` — `supabase/migrations/20261201224000_lock_p2p_until_custody_provider.sql`
`20261201230500` — `supabase/migrations/20261201230500_p2p_destination_match_and_reporting.sql`
`20261202140600` — `supabase/migrations/20261202140600_p2p_payment_proof_and_beneficiary_receipt.sql`
`20261202141800` — `supabase/migrations/20261202141800_admin_p2p_reconciliation_queue.sql`
`20261202143100` — `supabase/migrations/20261202143100_admin_p2p_beneficiary_nominations.sql`
`20261202210000` — `supabase/migrations/20261202210000_p2p_history_and_financial_receipt_archives.sql`
`20261204100000` — `supabase/migrations/20261204100000_p2p_beneficiary_controls_and_audit.sql`
`20261204110000` — `supabase/migrations/20261204110000_secure_legacy_freight_handover_rpc.sql`
`20261204120000` — `supabase/migrations/20261204120000_fix_ambiguous_delivered_at_in_freight_status_rpc.sql`
`20261204130000` — `supabase/migrations/20261204130000_harden_email_verification_truth_source.sql`
`20261204150000` — `supabase/migrations/20261204150000_separate_financial_release_and_commercial_completion.sql`
`20261204170000` — `supabase/migrations/20261204170000_admin_archive_p2p_beneficiary_accounts.sql`
`20261204170100` — `supabase/migrations/20261204170100_p2p_archived_account_selection_guards.sql`
`20261205100000` — `supabase/migrations/20261205100000_harden_marketplace_security_definer_search_paths.sql`
`20261205100100` — `supabase/migrations/20261205100100_secure_marketplace_release_and_payout_bank_details.sql`

Estas migrações podem incluir alterações pendentes, baselines, migrações consolidadas ou ficheiros reescritos/renomeados. A ausência no ledger não significa automaticamente que devam ser aplicadas. Cada uma precisa de classificação por dependências, objectos afectados, estado real de produção e histórico de commits.

## 7. Verificações read-only do estado actual de produção

Na consulta de 2026-12-05 foram confirmados:

- A constraint `pre_orders_destination_coordinates_pair` existe em `public.pre_orders`.
- As constraints de preço, método de cotação, estado da cotação, distância e duração existem em `public.freight_loads`.
- A política `Freight parties can view location history` existe em `public.freight_load_location_history`, para SELECT de utilizadores autenticados.
- `create_marketplace_pre_order` existe; execução negada a `anon` e permitida a `authenticated`.
- `cancel_pre_order` existe; execução negada a `anon` e permitida a `authenticated`.
- `create_authorized_recipient_payment_intent` existe; execução negada a `anon` e permitida a `authenticated`.
- `get_public_user_profile` existe; execução negada a `anon` e `authenticated`.
- O job cron `email-outbox-every-minute` existe.
- A RPC `get_freight_pricing_settings()` existe; execução negada a `anon` e permitida a `authenticated`.
- O nome do segredo Vault `agrilink_email_outbox_worker` existe. O valor do segredo não foi lido nem exposto.
- As tabelas internas `email_outbox`, `map_geocoding_cache`, `map_geocoding_state`, `notification_push_queue`, `payment_intent_rate_limits`, `payment_webhook_events`, `api_rate_limits` e `freight_pricing_settings` existem; as verificações de privilégios não encontraram SELECT para `anon`/ `authenticated` nem INSERT para `authenticated`.
- O comando do job cron `email-outbox-every-minute` contém a referência ao header de segredo do worker; foi verificada apenas a presença do header, nunca o seu valor.

Estas verificações demonstram que vários objectos associados às divergências estão presentes no estado actual de produção. Em particular, o estado vivo confirma os objectos/ACLs que faltam ou diferem em alguns ficheiros locais: constraints e política de histórico, RPCs autenticadas, revogações das tabelas internas e worker de email. Isto reduz o risco de inferir que esses objectos estão ausentes apenas porque o ficheiro local diverge.

Não provam que cada migração foi aplicada pelo ledger, nem substituem a comparação completa de definições, grants, dependências e dados. As divergências de conteúdo continuam a ser mantidas no inventário e não devem ser corrigidas retroactivamente nos timestamps aplicados.

## 8. Ensaio de actualização: estado e bloqueio

O workflow `.github/workflows/supabase-clean-migration-replay.yml` executa um stack Supabase local vazio, faz `supabase db reset` e valida o replay integral. Esse ensaio passou.

**Isto não é um ensaio de actualização de produção.** O workflow não recebe uma cópia do esquema de produção e não tem ligação configurada à base de dados remota. O CI da aplicação também usa PostgreSQL isolado para fixtures, não um snapshot do projecto.

Não foi criado um Supabase Branch remoto, para evitar custos não autorizados. Também não foi executado `db reset --linked`, `db push`, `migration repair`, DDL na produção ou alteração do ledger.

### Plano seguro para o ensaio de actualização

1. Obter, numa sessão autorizada, um dump **apenas do esquema** de produção, sem dados de utilizadores, dados financeiros, valores de Vault, credenciais ou dados de cron.
2. Guardar o artefacto num local privado e temporário, com acesso limitado; não o commitar no repositório.
3. Restaurar esse snapshot numa instância PostgreSQL/Supabase descartável e sem ligação à produção.
4. Verificar a baseline e as extensões necessárias; registar os objectos, políticas, grants, funções, triggers, constraints e índices antes do teste.
5. Aplicar somente a migração forward-only candidata `20261205100100_secure_marketplace_release_and_payout_bank_details.sql`, depois de rever as dependências.
6. Comparar o estado antes/depois, executar os testes SQL financeiros e confirmar que nenhuma operação comercial, logística ou financeira avança indevidamente.
7. Repetir o ensaio a partir de um snapshot limpo e documentar os resultados e a recuperação.
8. Só então preparar uma janela de mudança e pedir autorização explícita para produção.

**Script de ensaio preparado:** `scripts/rehearse-production-schema-upgrade.sh`. O script cria uma stack Supabase local descartável com ID e portas próprios, obtém apenas o schema através de `supabase db dump --db-url`, restaura-o localmente, aplica a migração candidata e verifica os invariantes de segurança e remoção dos triggers antigos. O dump fica em `/tmp` e é eliminado no encerramento. O script não executa comandos de escrita na ligação de produção.

Para o executar, é necessário configurar `AGRILINK_PRODUCTION_READONLY_DB_URL` com uma ligação de base de dados de **leitura apenas**, guardada num gestor de segredos (não no chat, ficheiro ou histórico de comandos), e ter Supabase CLI, Docker e `psql`. A execução real ainda não foi feita porque essa credencial não está configurada/disponível nesta sessão.

**Pré-condição em falta:** não existe neste workflow um snapshot de esquema de produção nem uma instância descartável aprovada para o ensaio. Sem isso, não é correcto declarar o ensaio de actualização concluído.

## 9. Decisão operacional

- **Não** usar `supabase db push` contra produção.
- **Não** usar `supabase migration repair` para forçar equivalência entre versões.
- **Não** restaurar em massa os 104 ficheiros locais ausentes do ledger.
- **Não** reconstruir automaticamente os 67 registos remotos sem ficheiro local.
- Manter a migração candidata `20261205100100_secure_marketplace_release_and_payout_bank_details.sql` fora de produção até concluir a revisão das divergências e o ensaio de actualização.
- Manter pagamentos e payouts reais desactivados até validação end-to-end e autorização operacional separada.

**Conclusão:** a reconciliação identificou 37 aliases exactos e separou 17 divergências por conteúdo. Ainda existem 67 versões remotas sem fonte local exacta e 104 migrações locais sem correspondência remota exacta. O replay limpo está validado; o ensaio de upgrade sobre o esquema de produção continua bloqueado por falta de snapshot e ambiente descartável. Nenhuma alteração foi feita na produção.
