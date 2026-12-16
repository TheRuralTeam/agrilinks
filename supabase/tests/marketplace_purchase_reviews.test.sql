-- Contract checks for verified marketplace reviews.
do $$
declare
  v_definition text;
begin
  if to_regclass('public.marketplace_purchase_reviews') is null then
    raise exception 'PURCHASE_REVIEW_TABLE_MISSING';
  end if;
  select pg_get_functiondef('public.submit_marketplace_purchase_review(uuid,smallint,smallint,text)'::regprocedure)
    into v_definition;
  if position('buyer_receipt_confirmed_at' in v_definition) = 0
     or position('supplier_handover_confirmed_at' in v_definition) = 0
     or position('driver_pickup_confirmed_at' in v_definition) = 0
     or position('driver_delivery_confirmed_at' in v_definition) = 0
     or position('freight_delivery_evidence' in v_definition) = 0 then
    raise exception 'PURCHASE_REVIEW_DELIVERY_GATES_MISSING';
  end if;
  if has_table_privilege('authenticated','public.marketplace_purchase_reviews','INSERT')
     or has_table_privilege('authenticated','public.marketplace_purchase_reviews','UPDATE') then
    raise exception 'DIRECT_REVIEW_MUTATION_ALLOWED';
  end if;
  if not has_function_privilege('authenticated','public.submit_marketplace_purchase_review(uuid,smallint,smallint,text)','EXECUTE') then
    raise exception 'REVIEW_RPC_NOT_GRANTED';
  end if;
end $$;
