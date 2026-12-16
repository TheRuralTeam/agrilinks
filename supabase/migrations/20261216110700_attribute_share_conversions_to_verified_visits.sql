-- Attribute a conversion only to a recent product visit/click from the same pseudonymous visitor token.
create unique index if not exists product_share_events_conversion_order_uidx
  on public.product_share_events(pre_order_id)
  where event_type = 'conversion' and pre_order_id is not null;

create or replace function public.record_product_share_event(
  p_product_id uuid,
  p_event_type text,
  p_visitor_token uuid default null,
  p_pre_order_id uuid default null
) returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_order public.pre_orders%rowtype;
begin
  if p_product_id is null or p_event_type not in ('visit', 'click', 'conversion') then
    raise exception 'INVALID_PRODUCT_SHARE_EVENT' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.products p
    where p.id = p_product_id and p.status = 'active'
  ) then
    raise exception 'PRODUCT_NOT_PUBLIC' using errcode = 'P0002';
  end if;

  if p_event_type = 'conversion' then
    if v_actor is null or p_pre_order_id is null or p_visitor_token is null then
      raise exception 'AUTHENTICATED_ATTRIBUTED_PURCHASE_REQUIRED' using errcode = '42501';
    end if;
    select po.* into v_order
    from public.pre_orders po
    where po.id = p_pre_order_id
      and po.product_id = p_product_id
      and po.user_id = v_actor
      and po.payment_status = 'paid'
      and po.status = 'accepted';
    if not found then
      raise exception 'VERIFIED_PRODUCT_CONVERSION_REQUIRED' using errcode = '23514';
    end if;
    if not exists (
      select 1 from public.product_share_events e
      where e.product_id = p_product_id
        and e.visitor_token = p_visitor_token
        and e.event_type in ('visit', 'click')
        and e.created_at >= now() - interval '30 days'
    ) then
      raise exception 'PRODUCT_SHARE_ATTRIBUTION_REQUIRED' using errcode = '23514';
    end if;
  elsif p_pre_order_id is not null then
    raise exception 'ORDER_NOT_ALLOWED_FOR_NON_CONVERSION' using errcode = '22023';
  end if;

  insert into public.product_share_events (
    product_id, event_type, visitor_token, actor_id, pre_order_id
  ) values (
    p_product_id, p_event_type, p_visitor_token, v_actor,
    case when p_event_type = 'conversion' then p_pre_order_id else null end
  )
  on conflict do nothing;

  return found;
end;
$function$;
revoke all on function public.record_product_share_event(uuid, text, uuid, uuid) from public;
grant execute on function public.record_product_share_event(uuid, text, uuid, uuid) to anon, authenticated;
