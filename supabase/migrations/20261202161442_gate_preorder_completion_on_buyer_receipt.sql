-- Gate pre-order completion on buyer receipt, never on the driver's delivery declaration.
-- Also ensure the generic freight status RPC records the delivery-confirmation timestamp.
begin;

create or replace function public.sync_pre_order_with_freight_load()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = old.status or new.pre_order_id is null then
    return new;
  end if;

  -- A driver marking the load delivered is not buyer acceptance.
  -- Completion is handled only by complete_pre_order_after_buyer_receipt().
  if new.status = 'cancelled' then
    update public.pre_orders
    set status = 'cancelled',
        updated_at = now()
    where id = new.pre_order_id
      and status = 'accepted';

    if found then
      insert into public.audit_logs (event_type, action, user_id, details)
      values (
        'PRE_ORDER_STATUS_CHANGED',
        'FREIGHT_LOAD_CANCELLED',
        coalesce(new.driver_id, auth.uid()),
        jsonb_build_object(
          'pre_order_id', new.pre_order_id,
          'freight_load_id', new.id,
          'new_status', 'cancelled'
        )
      );
    end if;
  end if;

  return new;
end;
$$;

create or replace function public.complete_pre_order_after_buyer_receipt()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.pre_orders%rowtype;
begin
  if old.buyer_receipt_confirmed_at is not null
     or new.buyer_receipt_confirmed_at is null then
    return new;
  end if;

  if new.pre_order_id is null then
    return new;
  end if;

  if new.status <> 'delivered'
     or new.driver_id is null
     or new.supplier_handover_confirmed_at is null
     or new.driver_pickup_confirmed_at is null
     or new.driver_delivery_confirmed_at is null
     or not exists (
       select 1
       from public.freight_delivery_evidence de
       where de.freight_load_id = new.id
         and de.driver_id = new.driver_id
     ) then
    raise exception 'EVIDENCE_BACKED_DELIVERY_REQUIRED_BEFORE_PREORDER_COMPLETION'
      using errcode = '23514';
  end if;

  select po.* into v_order
  from public.pre_orders po
  where po.id = new.pre_order_id
  for update;

  if not found then
    raise exception 'LINKED_PRE_ORDER_NOT_FOUND' using errcode = 'P0002';
  end if;

  if v_order.payment_status is distinct from 'paid' then
    raise exception 'PAID_PRE_ORDER_REQUIRED_BEFORE_COMPLETION' using errcode = '23514';
  end if;

  if v_order.status = 'completed' then
    return new;
  end if;

  if v_order.status is distinct from 'accepted' then
    raise exception 'PRE_ORDER_NOT_ACCEPTED_FOR_COMPLETION' using errcode = '23514';
  end if;

  update public.pre_orders
  set status = 'completed',
      updated_at = now()
  where id = v_order.id
    and status = 'accepted';

  if found then
    insert into public.audit_logs (event_type, action, user_id, details)
    values (
      'PRE_ORDER_STATUS_CHANGED',
      'BUYER_RECEIPT_CONFIRMED',
      auth.uid(),
      jsonb_build_object(
        'pre_order_id', new.pre_order_id,
        'freight_load_id', new.id,
        'new_status', 'completed',
        'buyer_receipt_confirmed_at', new.buyer_receipt_confirmed_at
      )
    );
  end if;

  return new;
end;
$$;

drop trigger if exists trg_complete_pre_order_after_buyer_receipt on public.freight_loads;
create trigger trg_complete_pre_order_after_buyer_receipt
after update of buyer_receipt_confirmed_at on public.freight_loads
for each row
execute function public.complete_pre_order_after_buyer_receipt();

revoke all on function public.complete_pre_order_after_buyer_receipt() from public, anon, authenticated;

-- Keep the RPC compatible, but ensure its delivered transition satisfies the
-- settlement gate timestamp. The evidence trigger still rejects delivery without proof.
create or replace function public.advance_freight_load_status(
  p_freight_load_id uuid,
  p_status text
)
returns table(id uuid, status text, driver_id uuid, in_transit_at timestamptz, delivered_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor_id uuid := auth.uid();
  v_user_type text;
  v_email_verified boolean;
  v_load public.freight_loads%rowtype;
  v_order public.pre_orders%rowtype;
  v_event_type text;
begin
  if v_actor_id is null then raise exception 'Authentication required' using errcode='42501'; end if;
  if p_status not in ('at_pickup','in_transit','delivered') then
    raise exception 'Invalid freight load status' using errcode='22023';
  end if;

  select user_type::text, email_verified
  into v_user_type, v_email_verified
  from public.users where public.users.id=v_actor_id;

  if v_user_type is distinct from 'motorista'
    and not public.has_role(v_actor_id,'admin'::public.app_role) then
    raise exception 'Only an eligible driver can update a freight load' using errcode='42501';
  end if;
  if v_email_verified is distinct from true then
    raise exception 'A verified email is required to update a freight load' using errcode='42501';
  end if;

  select * into v_load
  from public.freight_loads
  where public.freight_loads.id=p_freight_load_id
  for update;
  if not found then raise exception 'Freight load not found' using errcode='P0002'; end if;

  if v_load.driver_id is distinct from v_actor_id
    and not public.has_role(v_actor_id,'admin'::public.app_role) then
    raise exception 'Only the assigned driver can update this freight load' using errcode='42501';
  end if;

  if v_load.pre_order_id is not null and p_status in ('in_transit','delivered') then
    select * into v_order
    from public.pre_orders
    where public.pre_orders.id=v_load.pre_order_id
    for update;
    if not found then raise exception 'Linked order not found' using errcode='P0002'; end if;
    if v_order.payment_status is distinct from 'paid' then
      raise exception 'The order must be paid before transport status can advance' using errcode='42501';
    end if;
    if p_status='in_transit' and v_load.driver_quote_status is distinct from 'approved' then
      raise exception 'The buyer must approve the driver delivery price before transport starts' using errcode='42501';
    end if;
  end if;

  if not (
       (v_load.status='accepted' and p_status='at_pickup')
    or (v_load.status='at_pickup' and p_status='in_transit')
    or (v_load.status='in_transit' and p_status='delivered')
  ) then
    raise exception 'Invalid freight load status transition' using errcode='22023';
  end if;

  update public.freight_loads
  set status=p_status,
      driver_arrived_at=case when p_status='at_pickup' then now() else driver_arrived_at end,
      driver_pickup_confirmed_at=case when p_status='in_transit' then now() else public.freight_loads.driver_pickup_confirmed_at end,
      in_transit_at=case when p_status='in_transit' then now() else public.freight_loads.in_transit_at end,
      delivered_at=case when p_status='delivered' then coalesce(public.freight_loads.delivered_at, now()) else public.freight_loads.delivered_at end,
      driver_delivery_confirmed_at=case when p_status='delivered' then coalesce(driver_delivery_confirmed_at, now()) else public.freight_loads.driver_delivery_confirmed_at end,
      updated_at=now()
  where public.freight_loads.id=p_freight_load_id
    and public.freight_loads.driver_id=v_load.driver_id
    and public.freight_loads.status=v_load.status
  returning * into v_load;

  if not found then raise exception 'Freight load status changed concurrently' using errcode='40001'; end if;

  v_event_type := case p_status
    when 'at_pickup' then 'driver_pickup'
    when 'in_transit' then 'driver_departure'
    when 'delivered' then 'driver_delivery'
  end;

  insert into public.freight_load_events (freight_load_id, actor_id, event_type)
  values (v_load.id, v_actor_id, v_event_type);

  return query select v_load.id, v_load.status::text, v_load.driver_id, v_load.in_transit_at, v_load.delivered_at;
end;
$function$;

commit;
