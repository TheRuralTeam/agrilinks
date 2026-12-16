-- Require the complete, evidence-backed delivery lifecycle before a buyer can rate a purchase.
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
  if p_pre_order_id is null or p_supplier_rating not between 0 and 5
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
      and de.latitude between -90 and 90
      and de.longitude between -180 and 180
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
