-- Reconstruct backend-only stock audit relations missing from clean migration replay.
-- Production catalog was inspected and these definitions are reproduced exactly.
-- Existing production relations are left untouched by IF NOT EXISTS.
begin;
create schema if not exists private;

create table if not exists private.marketplace_stock_reconciliation_audit (
  id uuid primary key default gen_random_uuid(),
  pre_order_id uuid not null references public.pre_orders(id) on delete no action,
  product_id uuid not null references public.products(id) on delete no action,
  quantity integer not null check (quantity > 0),
  reason text not null,
  actor_id uuid references auth.users(id),
  created_at timestamptz not null default now(),
  constraint marketplace_stock_reconciliation_audit_pre_order_id_reason_key unique (pre_order_id, reason)
);

create table if not exists private.marketplace_stock_balance_reconciliation_audit (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete no action,
  quantity integer not null check (quantity > 0),
  reason text not null,
  evidence jsonb not null default '{}'::jsonb,
  actor_id uuid references auth.users(id),
  created_at timestamptz not null default now(),
  constraint marketplace_stock_balance_reconciliation__product_id_reason_key unique (product_id, reason)
);

create index if not exists marketplace_stock_reconciliation_audit_pre_order_id_reason_key
  on private.marketplace_stock_reconciliation_audit (pre_order_id, reason);
create index if not exists marketplace_stock_balance_reconciliation__product_id_reason_key
  on private.marketplace_stock_balance_reconciliation_audit (product_id, reason);

alter table private.marketplace_stock_reconciliation_audit enable row level security;
alter table private.marketplace_stock_balance_reconciliation_audit enable row level security;

comment on table private.marketplace_stock_reconciliation_audit is
  'Backend-only stock reconciliation audit. RLS enabled; service_role/backend access only.';
comment on table private.marketplace_stock_balance_reconciliation_audit is
  'Backend-only stock balance reconciliation audit. RLS enabled; service_role/backend access only.';

do $verify$
begin
  if not (select relrowsecurity from pg_class where oid='private.marketplace_stock_reconciliation_audit'::regclass)
     or not (select relrowsecurity from pg_class where oid='private.marketplace_stock_balance_reconciliation_audit'::regclass) then
    raise exception 'Stock reconciliation audit RLS verification failed';
  end if;
  if has_table_privilege('anon','private.marketplace_stock_reconciliation_audit','SELECT')
     or has_table_privilege('authenticated','private.marketplace_stock_reconciliation_audit','SELECT')
     or has_table_privilege('anon','private.marketplace_stock_balance_reconciliation_audit','SELECT')
     or has_table_privilege('authenticated','private.marketplace_stock_balance_reconciliation_audit','SELECT') then
    raise exception 'Unexpected direct SELECT privilege on backend-only stock audit tables';
  end if;
end;
$verify$;
commit;