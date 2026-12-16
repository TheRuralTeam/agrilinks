begin;

create or replace function public.respond_to_pre_order(p_order_id uuid, p_status text)
returns table(id uuid, status text, updated_at timestamptz)
language plpgsql
security definer
set search_path = 'public', 'pg_temp'
as $function$
declare
  v_actor_id uuid := auth.uid();
  v_order public.pre_orders%rowtype;
  v_product public.products%rowtype;
  v_previous_status text;
  v_total numeric;
  v_conversation_id uuid;
begin
  if v_actor_id is null then
    raise exception 'Authentication required' using errcode='42501';
  end if;
  if p_order_id is null or p_status not in ('accepted','rejected') then
    raise exception 'Invalid producer response' using errcode='22023';
  end if;

  select * into v_order
  from public.pre_orders as po
  where po.id = p_order_id
  for update;

  if not found then raise exception 'Pre-order not found' using errcode='P0002'; end if;

  select * into v_product
  from public.products as p
  where p.id = v_order.product_id
  for update;

  if not found then raise exception 'Product not found' using errcode='P0002'; end if;
  if v_product.user_id is distinct from v_actor_id then
    raise exception 'Only the product owner can respond to this pre-order' using errcode='42501';
  end if;
  if v_order.status not in ('pending','aguardando') then
    raise exception 'Only pending pre-orders can receive a producer response' using errcode='22023';
  end if;
  if v_order.payment_status is distinct from 'unpaid' then
    raise exception 'PRE_ORDER_PAYMENT_STATE_INVALID' using errcode='22023';
  end if;

  if p_status = 'accepted' then
    if v_product.status <> 'active' then
      raise exception 'Product is no longer available' using errcode='22023';
    end if;
    if v_product.price is null or v_product.price < 0 then
      raise exception 'PRODUCT_PRICE_UNAVAILABLE' using errcode='22023';
    end if;
    v_total := v_order.quantity * v_product.price;
  end if;

  v_previous_status := v_order.status;

  update public.pre_orders as po
  set status = p_status,
      unit_price = case when p_status='accepted' then v_product.price else po.unit_price end,
      total_price = case when p_status='accepted' then v_total else po.total_price end,
      updated_at = now()
  where po.id = p_order_id
  returning * into v_order;

  if p_status = 'accepted' then
    -- Direct pairwise conversation only. Multi-party negotiation remains gated
    -- on MLS and is deliberately not emulated with the legacy conversation row.
    v_conversation_id := public.get_or_create_conversation(v_order.user_id, v_product.user_id);
  end if;

  insert into public.audit_logs(event_type,action,user_id,details)
  values (
    'PRE_ORDER_STATUS_CHANGED',
    'PRODUCER_PRE_ORDER_RESPONDED',
    v_actor_id,
    jsonb_build_object(
      'pre_order_id',p_order_id,
      'previous_status',v_previous_status,
      'new_status',p_status,
      'stock_reserved',v_order.stock_reserved,
      'unit_price',v_order.unit_price,
      'total_price',v_order.total_price,
      'buyer_supplier_conversation_id',v_conversation_id,
      'conversation_created_on_acceptance',p_status='accepted'
    )
  );

  return query select v_order.id,v_order.status::text,coalesce(v_order.updated_at,now());
end;
$function$;

commit;
