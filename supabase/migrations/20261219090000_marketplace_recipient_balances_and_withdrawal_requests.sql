-- Marketplace seller/driver earnings, withdrawal requests and GPS-optional verified reviews.
begin;

-- Delivery GPS is optional. Photo and recipient signature remain mandatory for a valid review.
create or replace function public.submit_marketplace_purchase_review(
  p_pre_order_id uuid,
  p_supplier_rating smallint,
  p_driver_rating smallint default null,
  p_comment text default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_order public.pre_orders%rowtype;
  v_supplier uuid;
  v_driver uuid;
  v_freight_id uuid;
  v_review_id uuid;
begin
  if v_actor is null then
    raise exception 'AUTHENTICATION_REQUIRED' using errcode = '42501';
  end if;
  if p_pre_order_id is null
     or p_supplier_rating not between 0 and 5
     or (p_driver_rating is not null and p_driver_rating not between 0 and 5)
     or (p_comment is not null and char_length(p_comment) > 1200) then
    raise exception 'INVALID_REVIEW_INPUT' using errcode = '22023';
  end if;

  select po.* into v_order
  from public.pre_orders po
  where po.id = p_pre_order_id
  for update;
  if not found or v_order.user_id is distinct from v_actor then
    raise exception 'PURCHASE_REVIEW_NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_order.status <> 'accepted' or v_order.payment_status <> 'paid' then
    raise exception 'PAID_ACCEPTED_PURCHASE_REQUIRED' using errcode = '23514';
  end if;

  select p.user_id into v_supplier
  from public.products p
  where p.id = v_order.product_id;
  if v_supplier is null then
    raise exception 'PURCHASE_SUPPLIER_NOT_FOUND' using errcode = '23503';
  end if;

  select fl.id, fl.driver_id into v_freight_id, v_driver
  from public.freight_loads fl
  where fl.pre_order_id = v_order.id
    and fl.status = 'delivered'
    and fl.supplier_handover_confirmed_at is not null
    and fl.driver_pickup_confirmed_at is not null
    and fl.driver_delivery_confirmed_at is not null
    and fl.buyer_receipt_confirmed_at is not null
    and fl.driver_id is not null
  order by fl.delivered_at desc nulls last
  limit 1;

  if v_freight_id is null or v_driver is null then
    raise exception 'BUYER_CONFIRMED_DELIVERY_REQUIRED' using errcode = '23514';
  end if;
  if not exists (
    select 1 from public.freight_delivery_evidence de
    where de.freight_load_id = v_freight_id
      and de.driver_id = v_driver
      and de.photo_path is not null
      and de.signature_path is not null
  ) then
    raise exception 'DELIVERY_EVIDENCE_REQUIRED_FOR_REVIEW' using errcode = '23514';
  end if;
  if p_driver_rating is null then
    raise exception 'DRIVER_RATING_REQUIRED' using errcode = '22023';
  end if;

  insert into public.marketplace_purchase_reviews (
    pre_order_id, reviewer_id, supplier_id, driver_id,
    supplier_rating, driver_rating, comment
  ) values (
    v_order.id, v_actor, v_supplier, v_driver,
    p_supplier_rating, p_driver_rating, nullif(btrim(p_comment), '')
  )
  on conflict (pre_order_id, reviewer_id) do update
  set supplier_id = excluded.supplier_id,
      driver_id = excluded.driver_id,
      supplier_rating = excluded.supplier_rating,
      driver_rating = excluded.driver_rating,
      comment = excluded.comment,
      updated_at = now()
  returning id into v_review_id;

  return v_review_id;
end;
$function$;

revoke all on function public.submit_marketplace_purchase_review(uuid, smallint, smallint, text) from public, anon;
grant execute on function public.submit_marketplace_purchase_review(uuid, smallint, smallint, text) to authenticated;

-- Private self-service projection: only the authenticated recipient can inspect their own balances.
create or replace function public.get_my_marketplace_earnings()
returns table (
  blocked_balance numeric,
  available_to_request numeric,
  payout_in_progress numeric,
  paid_total numeric,
  currency text
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception 'AUTHENTICATION_REQUIRED' using errcode = '42501';
  end if;

  return query
  with recipient_allocations as (
    select pa.id, pa.amount, pa.currency, pa.status
    from public.payment_allocations pa
    where pa.recipient_user_id = v_actor
      and pa.allocation_type in ('seller','driver')
  ),
  payout_state as (
    select mp.payment_allocation_id, mp.status, mp.amount
    from public.marketplace_payouts mp
    where mp.recipient_user_id = v_actor
  )
  select
    coalesce((select sum(a.amount) from recipient_allocations a where a.status = 'blocked'), 0)::numeric,
    coalesce((
      select sum(a.amount)
      from recipient_allocations a
      left join payout_state p on p.payment_allocation_id = a.id
      where a.status = 'available'
        and (p.status is null or p.status in ('awaiting_beneficiary_verification','failed'))
    ), 0)::numeric,
    coalesce((
      select sum(p.amount) from payout_state p
      where p.status in ('awaiting_manual_payout','processing')
    ), 0)::numeric,
    coalesce((select sum(p.amount) from payout_state p where p.status = 'paid'), 0)::numeric,
    'AOA'::text;
end;
$function$;

revoke all on function public.get_my_marketplace_earnings() from public, anon;
grant execute on function public.get_my_marketplace_earnings() to authenticated;

-- A withdrawal request never sends money automatically: it queues eligible payouts
-- for the finance team, linked to the user's already verified payout destination.
create or replace function public.request_my_marketplace_payout()
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_beneficiary_id uuid;
  v_count integer := 0;
  v_user_type text;
begin
  if v_actor is null then
    raise exception 'AUTHENTICATION_REQUIRED' using errcode = '42501';
  end if;

  select u.user_type::text into v_user_type
  from public.users u where u.id = v_actor;
  if v_user_type not in ('agricultor','motorista') then
    raise exception 'PAYOUT_NOT_AVAILABLE_FOR_THIS_PROFILE' using errcode = '42501';
  end if;

  select b.id into v_beneficiary_id
  from public.marketplace_payout_beneficiaries b
  where b.user_id = v_actor and b.status = 'verified'
  order by b.verified_at desc nulls last, b.created_at desc
  limit 1
  for update;

  if v_beneficiary_id is null then
    raise exception 'VERIFIED_PAYOUT_BENEFICIARY_REQUIRED' using errcode = '23514';
  end if;

  with eligible as (
    select p.id
    from public.marketplace_payouts p
    join public.payment_allocations a on a.id = p.payment_allocation_id
    where p.recipient_user_id = v_actor
      and p.status in ('awaiting_beneficiary_verification','failed')
      and a.status = 'available'
    for update of p
  ),
  updated as (
    update public.marketplace_payouts p
    set beneficiary_id = v_beneficiary_id,
        status = 'awaiting_manual_payout',
        failure_reason = null,
        updated_at = now()
    from eligible e
    where p.id = e.id
    returning p.id, p.amount, p.payout_type
  ),
  audited as (
    insert into public.marketplace_payout_audit (
      payout_id, beneficiary_id, actor_id, action, metadata
    )
    select u.id, v_beneficiary_id, v_actor, 'recipient_requested_payout',
           jsonb_build_object('amount', u.amount, 'payout_type', u.payout_type)
    from updated u
    returning id
  )
  select count(*) into v_count from updated;

  if v_count = 0 then
    raise exception 'NO_AVAILABLE_MARKETPLACE_BALANCE_TO_WITHDRAW' using errcode = '23514';
  end if;

  return v_count;
end;
$function$;

revoke all on function public.request_my_marketplace_payout() from public, anon;
grant execute on function public.request_my_marketplace_payout() to authenticated;

commit;
