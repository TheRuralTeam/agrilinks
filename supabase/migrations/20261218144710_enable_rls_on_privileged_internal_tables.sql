-- Close direct table access on internal payment and reconciliation tables.
-- These relations are intentionally backend-only: current catalog inspection found
-- no direct grants to anon or authenticated. service_role bypasses RLS and the
-- existing SECURITY DEFINER routines continue to use their owner privileges.
-- No client-facing policies are created by design.

begin;

alter table public.p2p_manual_bank_configuration enable row level security;
do $enable_existing_stock_audit_rls$
begin
  if to_regclass('private.marketplace_stock_reconciliation_audit') is not null then
    alter table private.marketplace_stock_reconciliation_audit enable row level security;
  end if;
  if to_regclass('private.marketplace_stock_balance_reconciliation_audit') is not null then
    alter table private.marketplace_stock_balance_reconciliation_audit enable row level security;
  end if;
end;
$enable_existing_stock_audit_rls$;
alter table private.authorized_payment_receipt_reviews enable row level security;

comment on table public.p2p_manual_bank_configuration is
  'Backend-only payment configuration. RLS enabled; no direct anon/authenticated grants or client policies.';
do $comment_existing_stock_audit$
begin
  if to_regclass('private.marketplace_stock_reconciliation_audit') is not null then
    comment on table private.marketplace_stock_reconciliation_audit is
      'Backend-only stock reconciliation audit. RLS enabled; service_role/backend access only.';
  end if;
  if to_regclass('private.marketplace_stock_balance_reconciliation_audit') is not null then
    comment on table private.marketplace_stock_balance_reconciliation_audit is
      'Backend-only stock balance reconciliation audit. RLS enabled; service_role/backend access only.';
  end if;
end;
$comment_existing_stock_audit$;
comment on table private.authorized_payment_receipt_reviews is
  'Backend-only authorized payment receipt review records. RLS enabled; owner/backend access only.';

do $verification$
begin
  if exists (
    select 1
    from (values
      ('public'::text, 'p2p_manual_bank_configuration'::text),
      ('private'::text, 'authorized_payment_receipt_reviews'::text)
    ) as expected(schema_name, table_name)
    join pg_namespace n on n.nspname = expected.schema_name
    join pg_class c on c.relnamespace = n.oid and c.relname = expected.table_name
    where not c.relrowsecurity
  ) then
    raise exception 'RLS verification failed for one or more backend-only tables';
  end if;

  if has_table_privilege('anon', 'public.p2p_manual_bank_configuration', 'SELECT')
     or has_table_privilege('authenticated', 'public.p2p_manual_bank_configuration', 'SELECT')
     or has_table_privilege('anon', 'private.authorized_payment_receipt_reviews', 'SELECT')
     or has_table_privilege('authenticated', 'private.authorized_payment_receipt_reviews', 'SELECT') then
    raise exception 'Unexpected direct SELECT grant found for anon/authenticated';
  end if;
end;
$verification$;

commit;
