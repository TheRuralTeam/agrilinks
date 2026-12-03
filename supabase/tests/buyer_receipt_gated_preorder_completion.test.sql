-- Read-only contract assertions for buyer-receipt-gated pre-order completion.
do $test$
declare
  v_sync_definition text;
  v_completion_definition text;
  v_advance_definition text;
begin
  select lower(pg_get_functiondef('public.sync_pre_order_with_freight_load()'::regprocedure))
    into v_sync_definition;
  if position('set status = ''completed''' in v_sync_definition) > 0 then
    raise exception 'DRIVER_DELIVERY_MUST_NOT_COMPLETE_PRE_ORDER';
  end if;

  select lower(pg_get_functiondef('public.complete_pre_order_after_buyer_receipt()'::regprocedure))
    into v_completion_definition;
  if position('buyer_receipt_confirmed_at' in v_completion_definition) = 0
     or position('driver_delivery_confirmed_at' in v_completion_definition) = 0
     or position('freight_delivery_evidence' in v_completion_definition) = 0
     or position('payment_status' in v_completion_definition) = 0
     or position('set status = ''completed''' in v_completion_definition) = 0 then
    raise exception 'BUYER_RECEIPT_COMPLETION_GATES_MISSING';
  end if;

  if not exists (
    select 1
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'freight_loads'
      and t.tgname = 'trg_complete_pre_order_after_buyer_receipt'
      and not t.tgisinternal
  ) then
    raise exception 'BUYER_RECEIPT_COMPLETION_TRIGGER_MISSING';
  end if;

  select lower(pg_get_functiondef('public.advance_freight_load_status(uuid,text)'::regprocedure))
    into v_advance_definition;
  if position('driver_delivery_confirmed_at' in v_advance_definition) = 0 then
    raise exception 'DRIVER_DELIVERY_CONFIRMATION_TIMESTAMP_NOT_WRITTEN';
  end if;
end;
$test$;
