-- Structural and ACL regression checks for marketplace history deletion guards.
do $history_delete_guards$
declare
  v_definition text;
begin
  if not exists (
    select 1 from pg_trigger
    where tgrelid = 'public.products'::regclass
      and tgname = 'trg_prevent_product_delete_with_marketplace_history'
      and not tgisinternal
  ) or not exists (
    select 1 from pg_trigger
    where tgrelid = 'public.pre_orders'::regclass
      and tgname = 'prepare_pre_order_for_deletion'
      and not tgisinternal
  ) or not exists (
    select 1 from pg_trigger
    where tgrelid = 'public.orders'::regclass
      and tgname = 'trg_prevent_order_delete_with_history'
      and not tgisinternal
  ) or not exists (
    select 1 from pg_trigger
    where tgrelid = 'public.freight_loads'::regclass
      and tgname = 'trg_prevent_freight_load_delete_with_history'
      and not tgisinternal
  ) then
    raise exception 'MARKETPLACE_HISTORY_DELETE_GUARD_TRIGGER_MISSING';
  end if;

  v_definition := pg_get_functiondef('public.admin_delete_product(uuid)'::regprocedure);
  if position('PRODUCT_HAS_MARKETPLACE_HISTORY_USE_ARCHIVE' in v_definition) = 0
     or position('public.pre_orders' in v_definition) = 0
     or position('public.orders' in v_definition) = 0
     or position('public.freight_loads' in v_definition) = 0
     or position('delete from public.comment_likes' in lower(v_definition))
        < position('PRODUCT_HAS_MARKETPLACE_HISTORY_USE_ARCHIVE' in v_definition) then
    raise exception 'ADMIN_PRODUCT_DELETE_MUST_FAIL_BEFORE_DESTRUCTIVE_DELETES';
  end if;

  if not (select prosecdef from pg_proc where oid = 'public.admin_delete_product(uuid)'::regprocedure)
     or has_function_privilege('anon', 'public.admin_delete_product(uuid)', 'EXECUTE') then
    raise exception 'ADMIN_PRODUCT_DELETE_SECURITY_OR_GRANTS_INVALID';
  end if;

  if position('order_transaction_events' in pg_get_functiondef('public.prevent_pre_order_delete_with_history()'::regprocedure)) = 0
     or position('payment_intents' in pg_get_functiondef('public.prevent_pre_order_delete_with_history()'::regprocedure)) = 0
     or position('freight_load_events' in pg_get_functiondef('public.prevent_freight_load_delete_with_history()'::regprocedure)) = 0
     or position('payment_allocations' in pg_get_functiondef('public.prevent_order_delete_with_history()'::regprocedure)) = 0 then
    raise exception 'MARKETPLACE_HISTORY_DELETE_GUARDS_MISSING_REFERENCED_LEDGER';
  end if;

  if to_regclass('public.freight_settlements') is null
     or not (select relrowsecurity from pg_class where oid = 'public.freight_settlements'::regclass)
     or not exists (
       select 1 from pg_policies
       where schemaname='public'
         and tablename='freight_settlements'
         and policyname='Freight participants can read settlements'
         and cmd='SELECT'
     )
     or not exists (
       select 1 from pg_policies
       where schemaname='public'
         and tablename='freight_settlements'
         and policyname='AgriLink admins can update freight settlements'
         and cmd='UPDATE'
     )
     or has_table_privilege('anon', 'public.freight_settlements', 'SELECT')
     or has_table_privilege('authenticated', 'public.freight_settlements', 'INSERT')
     or has_table_privilege('authenticated', 'public.freight_settlements', 'DELETE')
     or not has_table_privilege('authenticated', 'public.freight_settlements', 'UPDATE') then
    raise exception 'FREIGHT_SETTLEMENT_SCHEMA_OR_RLS_INVALID';
  end if;

  if to_regclass('public.freight_tracking_locations') is null
     or not (select relrowsecurity from pg_class where oid = 'public.freight_tracking_locations'::regclass)
     or not exists (
       select 1 from pg_policies
       where schemaname='public'
         and tablename='freight_tracking_locations'
         and policyname='Freight participants can read tracking locations'
         and cmd='SELECT'
     )
     or has_table_privilege('anon', 'public.freight_tracking_locations', 'SELECT')
     or has_table_privilege('authenticated', 'public.freight_tracking_locations', 'INSERT')
     or has_table_privilege('authenticated', 'public.freight_tracking_locations', 'DELETE') then
    raise exception 'LEGACY_FREIGHT_TRACKING_SCHEMA_OR_RLS_INVALID';
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='pre_orders' and column_name='deleted_at'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='pre_orders' and column_name='deleted_by'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='pre_orders' and column_name='deletion_reason'
  ) or not exists (
    select 1 from pg_constraint
    where conrelid='public.pre_orders'::regclass
      and conname='pre_orders_deleted_by_fkey'
      and contype='f'
  ) then
    raise exception 'PRE_ORDER_SOFT_DELETE_WORKFLOW_NOT_AVAILABLE';
  end if;
end;
$history_delete_guards$;
