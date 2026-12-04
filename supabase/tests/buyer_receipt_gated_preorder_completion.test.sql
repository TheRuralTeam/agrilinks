-- Regression contract: buyer receipt is logistics-only.
do $test$
declare
  v_advance_definition text;
begin
  if to_regprocedure('public.complete_pre_order_after_buyer_receipt()') is not null then
    raise exception 'LEGACY_LOGISTICS_TO_COMMERCIAL_COMPLETION_FUNCTION_MUST_BE_REMOVED';
  end if;

  if to_regprocedure('public.sync_pre_order_with_freight_load()') is not null then
    raise exception 'LEGACY_LOGISTICS_TO_COMMERCIAL_SYNC_FUNCTION_MUST_BE_REMOVED';
  end if;

  if exists (
    select 1
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'freight_loads'
      and t.tgname in (
        'trg_complete_pre_order_after_buyer_receipt',
        'sync_pre_order_after_freight_load_status'
      )
      and not t.tgisinternal
  ) then
    raise exception 'LOGISTICS_MUST_NOT_MUTATE_COMMERCIAL_PRE_ORDER_STATE';
  end if;

  select lower(pg_get_functiondef('public.advance_freight_load_status(uuid,text)'::regprocedure))
    into v_advance_definition;
  if position('driver_delivery_confirmed_at' in v_advance_definition) = 0 then
    raise exception 'DRIVER_DELIVERY_CONFIRMATION_TIMESTAMP_NOT_WRITTEN';
  end if;

  if not exists (
    select 1
    from pg_proc p
    where p.oid = 'public.admin_release_marketplace_allocations_after_delivery(uuid)'::regprocedure
      and p.prosecdef
  ) then
    raise exception 'EXPLICIT_ADMIN_FINANCIAL_RELEASE_COMMAND_REQUIRED';
  end if;

  raise notice 'PASS: logistics receipt does not advance commercial state; finance uses explicit admin command';
end;
$test$;
