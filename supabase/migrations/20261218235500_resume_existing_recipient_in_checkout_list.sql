-- Keep the payment-method list consistent with resumable marketplace intents.
-- An active intent must expose only its immutable, previously authorised recipient;
-- it must not make the checkout appear to have no available payment method.

create or replace function public.get_marketplace_payment_recipients(p_pre_order_id uuid)
returns table(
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
set search_path to ''
as $function$
declare
  v_order public.pre_orders%rowtype;
  v_load public.freight_loads%rowtype;
  v_existing_intent public.payment_intents%rowtype;
  v_recipient_snapshot jsonb;
  v_total numeric;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  select po.* into v_order
  from public.pre_orders po
  where po.id = p_pre_order_id
    and po.user_id = auth.uid();

  if not found then
    raise exception 'ORDER_NOT_FOUND' using errcode = 'P0002';
  end if;

  if v_order.status <> 'accepted'
     or coalesce(v_order.payment_status, 'unpaid') <> 'unpaid' then
    return;
  end if;

  -- Resume the same beneficiary captured in the active intent. Never substitute
  -- a different destination or expose a new recipient while this intent is active.
  select pi.* into v_existing_intent
  from public.payment_intents pi
  where pi.pre_order_id = v_order.id
    and pi.user_id = auth.uid()
    and pi.provider_id = 'agrilink_authorized_recipient'
    and pi.purpose = 'order_payment'
    and pi.status in ('created', 'pending', 'processing')
  order by pi.created_at desc
  limit 1;

  if found then
    v_recipient_snapshot := v_existing_intent.financial_snapshot -> 'recipient_snapshot';

    if v_existing_intent.financial_snapshot is null
       or nullif(v_existing_intent.financial_snapshot ->> 'recipient_id', '') is null
       or v_recipient_snapshot is null
       or nullif(v_recipient_snapshot ->> 'display_name', '') is null
       or nullif(v_recipient_snapshot ->> 'channel', '') is null
       or nullif(v_recipient_snapshot ->> 'account_identifier', '') is null
       or nullif(v_recipient_snapshot ->> 'account_holder', '') is null then
      raise exception 'PAYMENT_INTENT_RECIPIENT_SNAPSHOT_MISSING'
        using errcode = '22023';
    end if;

    return query
    select
      (v_existing_intent.financial_snapshot ->> 'recipient_id')::uuid,
      v_recipient_snapshot ->> 'display_name',
      v_recipient_snapshot ->> 'channel',
      v_recipient_snapshot ->> 'account_identifier',
      v_recipient_snapshot ->> 'account_holder',
      v_recipient_snapshot ->> 'instructions',
      coalesce(v_recipient_snapshot ->> 'currency', 'AOA');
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
  select
    r.id,
    r.display_name,
    r.channel,
    r.account_identifier,
    r.account_holder,
    r.instructions,
    r.currency
  from public.payment_authorized_recipients r
  where r.active is true
    and r.verified_at is not null
    and r.archived_at is null
    and r.custody_model in ('agrilink_account', 'licensed_partner')
    and r.custody_verified_at is not null
    and r.custody_created_by is not null
    and r.custody_verified_by is not null
    and r.custody_verified_by is distinct from r.custody_created_by
    and nullif(btrim(r.custody_owner_legal_name), '') is not null
    and nullif(btrim(r.custody_authorization_reference), '') is not null
    and (r.custody_model <> 'licensed_partner'
      or nullif(btrim(r.custody_partner_name), '') is not null)
    and (r.max_amount is null or r.max_amount >= v_total)
  order by r.sort_order, r.display_name;
end;
$function$;

revoke all on function public.get_marketplace_payment_recipients(uuid) from public, anon;
grant execute on function public.get_marketplace_payment_recipients(uuid) to authenticated;
