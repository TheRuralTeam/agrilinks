create or replace function public.get_marketplace_checkout_summary(p_pre_order_id uuid)
returns table(
  pre_order_id uuid,
  product_total numeric,
  freight_total numeric,
  total numeric,
  currency text,
  payment_ready boolean,
  reason text
)
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_order public.pre_orders%rowtype;
  v_load public.freight_loads%rowtype;
  v_freight numeric := 0;
  v_recipient_ready boolean := false;
  v_supplier_commission_rate numeric(4,2);
  v_freight_commission_rate numeric(4,2);
begin
  select po.* into v_order
  from public.pre_orders po
  where po.id = p_pre_order_id
    and po.user_id = auth.uid();

  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0002';
  end if;

  if v_order.status <> 'accepted' then
    return query select v_order.id, v_order.total_price, 0::numeric,
      v_order.total_price, 'AOA'::text, false, 'WAITING_SELLER_ACCEPTANCE'::text;
    return;
  end if;

  if coalesce(v_order.payment_status, 'unpaid') <> 'unpaid' then
    return query select v_order.id, v_order.total_price, 0::numeric,
      v_order.total_price, 'AOA'::text, false, 'ORDER_PAYMENT_NOT_UNPAID'::text;
    return;
  end if;

  if exists (
    select 1
    from public.payment_intents pi
    where pi.pre_order_id = v_order.id
      and pi.status in ('created', 'pending', 'processing')
  ) then
    return query select v_order.id, v_order.total_price, 0::numeric,
      v_order.total_price, 'AOA'::text, false, 'PAYMENT_ALREADY_IN_PROGRESS'::text;
    return;
  end if;

  select fl.* into v_load
  from public.freight_loads fl
  where fl.pre_order_id = v_order.id
  order by fl.created_at desc
  limit 1;

  if not found then
    return query select v_order.id, v_order.total_price, 0::numeric,
      v_order.total_price, 'AOA'::text, false, 'WAITING_FREIGHT_QUOTE'::text;
    return;
  end if;

  if v_load.driver_id is null
     or v_load.driver_quote_status is distinct from 'approved'
     or v_load.buyer_quote_approved is distinct from true
     or v_load.supplier_quote_approved is distinct from true
     or v_load.driver_offered_price is null
     or v_load.driver_offered_price <= 0 then
    return query select v_order.id, v_order.total_price, 0::numeric,
      v_order.total_price, 'AOA'::text, false, 'WAITING_FREIGHT_NEGOTIATION'::text;
    return;
  end if;

  v_freight := round(v_load.driver_offered_price, 2);

  -- The checkout and payment-intent RPC must use the same global commission source.
  -- Per-order terms are snapshotted atomically when the buyer creates the payment intent.
  select mcs.supplier_commission_rate, mcs.freight_commission_rate
    into v_supplier_commission_rate, v_freight_commission_rate
  from public.marketplace_commission_settings mcs
  where mcs.singleton is true;

  if not found
     or v_supplier_commission_rate is distinct from 10.00
     or v_freight_commission_rate not between 8.00 and 10.00 then
    return query select v_order.id, round(v_order.total_price, 2), v_freight,
      round(v_order.total_price, 2) + v_freight, 'AOA'::text,
      false, 'FINANCIAL_TERMS_REQUIRED'::text;
    return;
  end if;

  select exists (
    select 1
    from public.payment_authorized_recipients r
    where r.active is true
      and r.verified_at is not null
      and r.archived_at is null
      and r.custody_model in ('agrilink_account', 'licensed_partner', 'authorized_representative')
      and r.custody_verified_at is not null
      and r.custody_created_by is not null
      and r.custody_verified_by is not null
      and r.custody_verified_by is distinct from r.custody_created_by
      and nullif(btrim(r.custody_owner_legal_name), '') is not null
      and nullif(btrim(r.custody_authorization_reference), '') is not null
      and (r.custody_model <> 'licensed_partner'
        or nullif(btrim(r.custody_partner_name), '') is not null)
      and (r.custody_model <> 'authorized_representative'
        or nullif(btrim(r.custody_principal_legal_name), '') is not null)
      and (r.max_amount is null or r.max_amount >= round(v_order.total_price, 2) + v_freight)
  ) into v_recipient_ready;

  return query select v_order.id, round(v_order.total_price, 2), v_freight,
    round(v_order.total_price, 2) + v_freight, 'AOA'::text,
    v_recipient_ready,
    case when not v_recipient_ready
      then 'WAITING_PAYMENT_RECIPIENT' else 'READY' end;
end;
$function$;

comment on function public.get_marketplace_checkout_summary(uuid) is
'Checkout summary uses the global AgriLink commission configuration, matching create_authorized_recipient_payment_intent. Per-order financial terms are snapshotted atomically when payment intent is created.';