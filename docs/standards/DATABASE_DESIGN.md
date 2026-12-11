# AgriLink — Database Design e fotografia remota

## 1. Fonte e data

Fotografia read-only do Supabase AgriLink, ref oqcrfqtlfqwrxxmsjpaf, região sa-east-1, PostgreSQL 17.6.1.005, em 11-12-2026. Não foram lidos valores de negócio nem dados pessoais.

## 2. Inventário observado

- 159 tabelas em todos os schemas.
- 95 tabelas public.
- 249 migrations registadas no histórico remoto.
- Última migration observada: 20261209015356 agrilink_representative_custody_admin_projection.
- Schemas: public, private, security, auth, storage, realtime, vault, cron, net e supabase_migrations.
- Todas as 95 tabelas public indicaram RLS ativo na listagem compacta; isto não comprova policies seguras.
- 26 Edge Functions estavam ACTIVE no inventário separado.

## 3. Amostra de tabelas de domínio

| Domínio | Tabelas observadas |
|---|---|
| Identidade | users, public_user_profiles, user_roles, admin_permissions |
| Marketplace | products, product_likes, product_comments, market_prices |
| Compras | orders, pre_orders, marketplace_cart_orders, proforma_invoices |
| Pagamentos | payment_intents, payment_attempts, payment_allocations, payment_refunds, payment_idempotency_keys, payment_institutions, authorized_payment_reconciliations |
| P2P | p2p_orders, p2p_matches, p2p_beneficiaries, p2p_beneficiary_accounts, p2p_disputes, p2p_audit_logs |
| Logística | freight_loads, freight_load_locations, freight_load_location_history, freight_tracking_locations, freight_load_events, freight_delivery_evidence, driver_vehicles, driver_licenses, freight_settlements |
| Agentes | agent_referrals, agent_tasks, agent_events, agent_approvals, commissions |
| Sourcing | sourcing_requests, sourcing_supplier_leads, sourcing_supplier_quotes, sourcing_purchases, sourcing_activity_events |
| Comunicação | messages, conversations, notifications, email_outbox, push_subscriptions, notification_push_queue |
| Financeiro | wallets, transactions, marketplace_payouts, marketplace_payout_beneficiaries, marketplace_payout_audit |
| Auditoria/legal | audit_logs, order_transaction_events, legal_document_versions, legal_document_acceptances |
| Privado | private.identity_verification_cases, private.identity_verification_events, private.marketplace_payout_beneficiary_details |

A lista é representativa, não substitui export completo.

## 4. Relações confirmadas

A introspeção confirmou FKs de products.user_id, orders.user_id, pre_orders.user_id, messages.sender_id/receiver_id, agent_referrals.agent_id/referred_user_id, freight_loads.driver_id/created_by, freight_delivery_evidence.driver_id, payment_allocations.recipient_user_id e marketplace_payouts.recipient_user_id/paid_by para users.id.

~~~mermaid
erDiagram
 USERS ||--o{ PRODUCTS : publishes
 USERS ||--o{ ORDERS : places
 USERS ||--o{ PRE_ORDERS : places
 USERS ||--o{ MESSAGES : sends_or_receives
 USERS ||--o{ AGENT_REFERRALS : participates
 USERS ||--o{ FREIGHT_LOADS : drives_or_creates
 USERS ||--o{ PAYMENT_ALLOCATIONS : receives
 USERS ||--o{ MARKETPLACE_PAYOUTS : receives_or_approves
~~~

Diagrama parcial de FKs observadas; não é ERD completo.

## 5. Colunas confirmadas (amostra)

public.users inclui id uuid PK, email, phone, full_name, identity_document, province_id, municipality_id, email_verified, phone_verified, created_at, updated_at, avatar_url, agent_code, referred_by_agent_id, user_type enum (agente, agricultor, comprador, motorista), verified, verified_at, verified_by, is_root_admin, is_super_root, load_capacity_kg, auth_provider, email_provider e cover_url.

public.products inclui id, user_id, product_type, quantity numeric, price numeric, province_id, municipality_id, photos, status, coordenadas, category, reserved_quantity, unit, sale_unit, min_order_quantity, package_weight_kg, product_variety, product_condition e packaging_type. Foram observadas constraints quantity >= 0, price > 0 e unidades permitidas.

## 6. Inconsistências e riscos

1. Comparar as 249 migrations remotas com os ficheiros versionados; identificar versões remotas sem ficheiro, migrations locais pendentes e diferenças de checksum. Não fazer reset/rebuild.
2. Há modelos P2P e marketplace; documentar fronteiras para evitar estados e chamadas cruzadas.
3. Advisors reportou 77 FKs sem índice de cobertura e 70 índices não usados. Medir workload antes de criar/remover índices.
4. Advisors reportou 31 tabelas com RLS ativo e sem policies. Algumas podem ser privadas/inacessíveis por intenção; validar grants e consumidores.
5. Gerar snapshot completo de colunas, tipos, defaults, constraints, índices, policies, views, triggers e RPCs por domínio.

## 7. Regras

UUID quando apropriado; FK explícita; dinheiro em numeric; timestamps timestamptz UTC; quantidade sempre com unidade; estados controlados; constraints no banco para invariantes; índices guiados por query plans; dados sensíveis em schemas privados; histórico financeiro append-only; concorrência e stock em transações.

## 8. Migrations

Nunca editar migration aplicada nem resetar produção. Criar migration nova, testar em branch/base isolada, rever RLS/grants/FKs/triggers/RPCs, comparar histórico remoto e local, preparar backup/rollback, aplicar apenas com aprovação e confirmar schema remoto após execução. Distinguir ficheiro no Git, migration aplicada e feature validada.
