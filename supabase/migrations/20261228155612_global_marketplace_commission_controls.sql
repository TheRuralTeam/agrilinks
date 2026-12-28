begin;

-- Commission policy is global. New payment intents snapshot the current global
-- rates, but never create per-order configuration records.
create or replace function public.create_authorized_recipient_payment_intent(
  p_pre_order_id uuid,
  p_recipient_id uuid,
  p_idempotency_key uuid
)
returns table(
  intent_id uuid,
  pre_order_id uuid,
  amount numeric,
  currency text,
  status text,
  recipient_id uuid,
  recipient_name text,
  account_identifier text,
  channel text,
  bank_name text,
  account_holder text,
  instructions text
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order public.pre_orders%rowtype;
  v_load public.freight_loads%rowtype;
  v_rec public.payment_authorized_recipients%rowtype;
  v_intent public.payment_intents%rowtype;
  v_supplier_commission_rate numeric(4,2);
  v_freight_commission_rate numeric(4,2);
  v_supplier_id uuid;
  v_product numeric(15,2);
  v_freight numeric(15,2);
  v_total numeric(15,2);
  v_supplier_fee numeric(15,2);
  v_freight_fee numeric(15,2);
  v_intent_id uuid := gen_random_uuid();
  v_snapshot jsonb;
  v_recipient_snapshot jsonb;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;
  if p_pre_order_id is null or p_recipient_id is null or p_idempotency_key is null then
    raise exception 'INVALID_PAYMENT_REQUEST' using errcode = '22023';
  end if;

  select po.* into v_order
  from public.pre_orders as po
  where po.id = p_pre_order_id and po.user_id = auth.uid()
  for update;
  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0002';
  end if;

  select pi.* into v_intent
  from public.payment_intents as pi
  where pi.user_id = auth.uid() and pi.idempotency_key = p_idempotency_key
  for update;
  if found then
    if v_intent.pre_order_id is distinct from p_pre_order_id
       or v_intent.provider_id is distinct from 'agrilink_authorized_recipient'
       or v_intent.purpose is distinct from 'order_payment'
       or v_intent.financial_snapshot is null
       or v_intent.financial_snapshot->>'recipient_id' is distinct from p_recipient_id::text then
      raise exception 'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_REQUEST' using errcode = '22023';
    end if;
    v_recipient_snapshot := v_intent.financial_snapshot->'recipient_snapshot';
    return query select v_intent.id,v_intent.pre_order_id,v_intent.amount,
      v_intent.currency::text,v_intent.status,p_recipient_id,
      v_recipient_snapshot->>'display_name',v_recipient_snapshot->>'account_identifier',
      v_recipient_snapshot->>'channel',v_recipient_snapshot->>'bank_name',
      v_recipient_snapshot->>'account_holder',v_recipient_snapshot->>'instructions';
    return;
  end if;

  if v_order.status <> 'accepted' or coalesce(v_order.payment_status,'unpaid') <> 'unpaid' then
    raise exception 'CHECKOUT_NOT_READY' using errcode = '22023';
  end if;

  select pi.* into v_intent
  from public.payment_intents as pi
  where pi.pre_order_id = p_pre_order_id
    and pi.user_id = auth.uid()
    and pi.provider_id = 'agrilink_authorized_recipient'
    and pi.purpose = 'order_payment'
    and pi.status in ('created','pending','processing')
  order by pi.created_at desc
  limit 1
  for update;

  if found then
    if v_intent.financial_snapshot is null
       or v_intent.financial_snapshot->>'recipient_id' is distinct from p_recipient_id::text then
      raise exception 'PAYMENT_INTENT_ALREADY_EXISTS' using errcode = '23505';
    end if;
    v_recipient_snapshot := v_intent.financial_snapshot->'recipient_snapshot';
    return query select v_intent.id,v_intent.pre_order_id,v_intent.amount,
      v_intent.currency::text,v_intent.status,p_recipient_id,
      v_recipient_snapshot->>'display_name',v_recipient_snapshot->>'account_identifier',
      v_recipient_snapshot->>'channel',v_recipient_snapshot->>'bank_name',
      v_recipient_snapshot->>'account_holder',v_recipient_snapshot->>'instructions';
    return;
  end if;

  select fl.* into v_load
  from public.freight_loads as fl
  where fl.pre_order_id = p_pre_order_id
  order by fl.created_at desc
  limit 1
  for update;

  if not found or v_load.driver_id is null
     or v_load.driver_quote_status is distinct from 'approved'
     or v_load.buyer_quote_approved is distinct from true
     or v_load.supplier_quote_approved is distinct from true
     or v_load.driver_offered_price is null or v_load.driver_offered_price <= 0 then
    raise exception 'APPROVED_FREIGHT_QUOTE_REQUIRED' using errcode = '22023';
  end if;

  select mcs.supplier_commission_rate,mcs.freight_commission_rate
  into v_supplier_commission_rate,v_freight_commission_rate
  from public.marketplace_commission_settings as mcs
  where mcs.singleton is true
  for share;
  if not found then
    raise exception 'FINANCIAL_TERMS_REQUIRED' using errcode = '22023';
  end if;

  -- The global policy is the sole operational source. Rates are copied only
  -- into this payment's immutable financial snapshot below; no per-order
  -- commission configuration row is created or updated.

  select p.user_id into v_supplier_id
  from public.products as p where p.id = v_order.product_id;
  if v_supplier_id is null or v_supplier_id = auth.uid() then
    raise exception 'VALID_SUPPLIER_NOT_FOUND' using errcode = '23514';
  end if;

  v_product := round(v_order.total_price,2);
  v_freight := round(v_load.driver_offered_price,2);
  v_total := v_product + v_freight;
  v_supplier_fee := round(v_product * v_supplier_commission_rate / 100,2);
  v_freight_fee := round(v_freight * v_freight_commission_rate / 100,2);

  if v_product <= 0 or v_freight <= 0 or v_total <= 0
     or v_supplier_fee >= v_product or v_freight_fee >= v_freight then
    raise exception 'INVALID_FINANCIAL_TOTALS' using errcode = '22023';
  end if;

  select r.* into v_rec
  from public.payment_authorized_recipients as r
  where r.id = p_recipient_id
    and r.active is true
    and r.verified_at is not null
    and r.archived_at is null
    and r.custody_model in ('agrilink_account','licensed_partner','authorized_representative')
    and r.custody_verified_at is not null
    and r.custody_created_by is not null
    and r.custody_verified_by is not null
    and r.custody_verified_by is distinct from r.custody_created_by
    and nullif(btrim(r.custody_owner_legal_name),'') is not null
    and nullif(btrim(r.custody_authorization_reference),'') is not null
    and (r.custody_model <> 'licensed_partner'
      or nullif(btrim(r.custody_partner_name),'') is not null)
    and (r.custody_model <> 'authorized_representative'
      or nullif(btrim(r.custody_principal_legal_name),'') is not null)
    and (r.max_amount is null or r.max_amount >= v_total)
  for update;

  if not found then
    raise exception 'PAYMENT_RECIPIENT_UNAVAILABLE' using errcode = '22023';
  end if;

  v_recipient_snapshot := jsonb_build_object(
    'recipient_id',v_rec.id,'display_name',v_rec.display_name,'channel',v_rec.channel,
    'bank_name',v_rec.bank_name,'account_identifier',v_rec.account_identifier,
    'account_holder',v_rec.account_holder,'instructions',v_rec.instructions,
    'currency',v_rec.currency,'captured_at',now()
  );
  v_snapshot := jsonb_build_object(
    'payment_intent_id',v_intent_id,'pre_order_id',v_order.id,'buyer_id',auth.uid(),
    'product_id',v_order.product_id,'supplier_id',v_supplier_id,
    'freight_load_id',v_load.id,'driver_id',v_load.driver_id,
    'product_gross',v_product,'freight_gross',v_freight,'total_amount',v_total,
    'currency','AOA','supplier_commission_rate',v_supplier_commission_rate,
    'supplier_commission_amount',v_supplier_fee,'supplier_net_amount',v_product-v_supplier_fee,
    'freight_commission_rate',v_freight_commission_rate,
    'freight_commission_amount',v_freight_fee,'driver_net_amount',v_freight-v_freight_fee,
    'platform_fee_amount',v_supplier_fee+v_freight_fee,
    'recipient_id',v_rec.id,'recipient_snapshot',v_recipient_snapshot,'captured_at',now()
  );

  insert into public.payment_intents(
    id,user_id,provider_id,idempotency_key,amount,currency,status,purpose,description,
    provider_payload,financial_snapshot,refunded_amount,pre_order_id
  ) values (
    v_intent_id,auth.uid(),'agrilink_authorized_recipient',p_idempotency_key,
    v_total,'AOA','pending','order_payment',
    'Pagamento único AgriLink — mercadoria e transporte',
    jsonb_build_object('recipient_id',v_rec.id,'recipient_name',v_rec.display_name,
      'recipient_snapshot',v_recipient_snapshot),
    v_snapshot,0,p_pre_order_id
  ) returning * into v_intent;

  insert into public.payment_attempts(
    payment_intent_id,provider_id,attempt_number,status,request_payload,response_payload
  ) values (
    v_intent.id,'agrilink_authorized_recipient',1,'pending',
    jsonb_build_object('recipient_id',v_rec.id,'recipient_snapshot',v_recipient_snapshot),
    '{}'::jsonb
  );

  return query select v_intent.id,v_intent.pre_order_id,v_intent.amount,
    v_intent.currency::text,v_intent.status,v_rec.id,v_rec.display_name,
    v_rec.account_identifier,v_rec.channel,v_rec.bank_name,v_rec.account_holder,v_rec.instructions;
end;
$function$;

-- Keep the legacy read RPC compatible while sourcing its rate from the
-- singleton policy table instead of marketplace_payment_terms.
create or replace function public.admin_list_marketplace_commission_candidates()
returns table (
  pre_order_id uuid,
  product_total numeric,
  freight_total numeric,
  driver_id uuid,
  freight_commission_rate numeric,
  configured_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  perform public.assert_payment_admin();
  return query
  select po.id,
         round(po.total_price, 2),
         round(fl.driver_offered_price, 2),
         fl.driver_id,
         settings.freight_commission_rate,
         settings.updated_at
  from public.pre_orders po
  join lateral (
    select candidate.*
    from public.freight_loads candidate
    where candidate.pre_order_id = po.id
    order by candidate.created_at desc
    limit 1
  ) fl on true
  cross join public.marketplace_commission_settings settings
  where settings.singleton is true
    and po.status = 'accepted'
    and coalesce(po.payment_status, 'unpaid') = 'unpaid'
    and fl.driver_id is not null
    and fl.driver_quote_status = 'approved'
    and fl.buyer_quote_approved is true
    and fl.supplier_quote_approved is true
    and fl.driver_offered_price > 0
    and not exists (
      select 1 from public.payment_intents pi
      where pi.pre_order_id = po.id
    )
  order by po.created_at desc;
end;
$function$;

comment on function public.create_authorized_recipient_payment_intent(uuid,uuid,uuid) is
'Creates a marketplace payment intent using the singleton global commission policy. Rates are stored only in the immutable financial snapshot; no per-order commission settings are written.';

comment on function public.admin_list_marketplace_commission_candidates() is
'Legacy compatibility projection. Commission rates are read from the singleton global policy and are not configurable per order.';

commit;
