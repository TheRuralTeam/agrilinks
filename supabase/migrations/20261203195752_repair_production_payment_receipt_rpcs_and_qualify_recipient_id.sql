-- Repairs production RPCs used by buyer receipts and authorized recipient checkout.
-- The original 20261201240000 migration has an invalid timestamp and is intentionally
-- not replayed wholesale; this migration contains only the required, scoped functions.

create or replace function public.get_confirmed_authorized_payment_receipt(
  p_pre_order_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_intent public.payment_intents%rowtype;
  v_reconciliation public.authorized_payment_reconciliations%rowtype;
  v_recipient public.payment_authorized_recipients%rowtype;
  v_receipt_number text;
  v_validation_hash text;
  v_material text;
  v_last_four text;
begin
  if v_uid is null then
    raise exception 'TRANSACTION_RECEIPT_FORBIDDEN' using errcode = '42501';
  end if;

  select intent.* into v_intent
  from public.payment_intents intent
  join public.pre_orders pre_order on pre_order.id = intent.pre_order_id
  join public.authorized_payment_reconciliations reconciliation
    on reconciliation.payment_intent_id = intent.id
  where intent.pre_order_id = p_pre_order_id
    and intent.user_id = v_uid
    and pre_order.user_id = v_uid
    and pre_order.payment_status = 'paid'
    and intent.provider_id = 'agrilink_authorized_recipient'
    and intent.purpose = 'order_payment'
    and intent.status = 'succeeded'
    and reconciliation.buyer_id = v_uid
    and reconciliation.credited_amount = intent.amount
    and reconciliation.currency = intent.currency
  order by reconciliation.reconciled_at desc
  limit 1;

  if not found then
    raise exception 'PAYMENT_NOT_RECONCILED' using errcode = '22023';
  end if;

  select reconciliation.* into v_reconciliation
  from public.authorized_payment_reconciliations reconciliation
  where reconciliation.payment_intent_id = v_intent.id
    and reconciliation.buyer_id = v_uid
    and reconciliation.credited_amount = v_intent.amount
    and reconciliation.currency = v_intent.currency
  order by reconciliation.reconciled_at desc
  limit 1;

  if not found then
    raise exception 'PAYMENT_NOT_RECONCILED' using errcode = '22023';
  end if;

  select recipient.* into v_recipient
  from public.payment_authorized_recipients recipient
  where recipient.id = v_reconciliation.recipient_id;

  if not found then
    raise exception 'AUTHORIZED_PAYMENT_RECIPIENT_NOT_FOUND' using errcode = 'P0002';
  end if;

  v_receipt_number := 'AGR-PAY-' || upper(substr(replace(v_intent.id::text, '-', ''), 1, 12));
  v_last_four := right(regexp_replace(coalesce(v_recipient.account_identifier, ''), '[^0-9]', '', 'g'), 4);
  v_material := concat_ws(
    '|', v_receipt_number, v_intent.id, v_intent.pre_order_id,
    v_reconciliation.id, v_reconciliation.bank_credit_reference,
    v_reconciliation.credited_amount, v_reconciliation.currency,
    v_reconciliation.credited_at, v_reconciliation.reconciled_at
  );
  v_validation_hash := upper(encode(public.digest(v_material, 'sha256'), 'hex'));

  return jsonb_build_object(
    'receipt_number', v_receipt_number,
    'validation_hash', v_validation_hash,
    'generated_at', now(),
    'payment_intent_id', v_intent.id,
    'pre_order_id', v_intent.pre_order_id,
    'amount', v_reconciliation.credited_amount,
    'currency', v_reconciliation.currency,
    'transfer_reference', v_reconciliation.buyer_transfer_reference,
    'bank_credit_reference', v_reconciliation.bank_credit_reference,
    'credited_at', v_reconciliation.credited_at,
    'reconciled_at', v_reconciliation.reconciled_at,
    'recipient', jsonb_build_object(
      'name', v_recipient.display_name,
      'bank_name', v_recipient.bank_name,
      'account_last_four', nullif(v_last_four, '')
    )
  );
end;
$function$;

create or replace function public.get_my_confirmed_authorized_payment_receipt_ids()
returns uuid[]
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_pre_order_ids uuid[];
begin
  if v_uid is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  select coalesce(
    array_agg(distinct intent.pre_order_id order by intent.pre_order_id),
    array[]::uuid[]
  )
  into v_pre_order_ids
  from public.payment_intents intent
  join public.pre_orders pre_order
    on pre_order.id = intent.pre_order_id
   and pre_order.user_id = v_uid
  join public.authorized_payment_reconciliations reconciliation
    on reconciliation.payment_intent_id = intent.id
  where intent.user_id = v_uid
    and pre_order.payment_status = 'paid'
    and intent.provider_id = 'agrilink_authorized_recipient'
    and intent.purpose = 'order_payment'
    and intent.status = 'succeeded'
    and reconciliation.buyer_id = v_uid
    and reconciliation.credited_amount = intent.amount
    and reconciliation.currency = intent.currency;

  return v_pre_order_ids;
end;
$function$;

create or replace function public.get_marketplace_payment_recipients(p_pre_order_id uuid)
returns table (
  id uuid,
  display_name text,
  channel text,
  account_identifier text,
  account_holder text,
  instructions text,
  currency text
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_order public.pre_orders%rowtype;
  v_load public.freight_loads%rowtype;
  v_total numeric;
begin
  select pre_order.* into v_order
  from public.pre_orders pre_order
  where pre_order.id = p_pre_order_id
    and pre_order.user_id = auth.uid();

  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0002';
  end if;

  if v_order.status <> 'accepted'
     or coalesce(v_order.payment_status, 'unpaid') <> 'unpaid'
     or exists (
       select 1
       from public.payment_intents pi
       where pi.pre_order_id = v_order.id
         and pi.status in ('created','pending','processing')
     )
     or not exists (
       select 1
       from public.marketplace_payment_terms terms
       where terms.pre_order_id = v_order.id
     ) then
    return;
  end if;

  select fl.* into v_load
  from public.freight_loads fl
  where fl.pre_order_id = v_order.id
  order by fl.created_at desc
  limit 1;

  if not found
     or v_load.driver_id is null
     or v_load.driver_quote_status is distinct from 'approved'
     or v_load.buyer_quote_approved is distinct from true
     or v_load.supplier_quote_approved is distinct from true
     or v_load.driver_offered_price is null
     or v_load.driver_offered_price <= 0 then
    return;
  end if;

  v_total := round(v_order.total_price, 2) + round(v_load.driver_offered_price, 2);

  return query
  select recipient.id, recipient.display_name, recipient.channel,
         recipient.account_identifier, recipient.account_holder,
         recipient.instructions, recipient.currency
  from public.payment_authorized_recipients recipient
  where recipient.active is true
    and recipient.verified_at is not null
    and recipient.archived_at is null
    and (recipient.max_amount is null or recipient.max_amount >= v_total)
  order by recipient.sort_order, recipient.display_name;
end;
$function$;

revoke all on function public.get_confirmed_authorized_payment_receipt(uuid) from public, anon;
revoke all on function public.get_my_confirmed_authorized_payment_receipt_ids() from public, anon;
revoke all on function public.get_marketplace_payment_recipients(uuid) from public, anon;

grant execute on function public.get_confirmed_authorized_payment_receipt(uuid) to authenticated;
grant execute on function public.get_my_confirmed_authorized_payment_receipt_ids() to authenticated;
grant execute on function public.get_marketplace_payment_recipients(uuid) to authenticated;
