-- Preserve the payment, identity and driver-delivery gates from the
-- settlement lifecycle while the handover trigger enforces evidence before transit.
create or replace function public.advance_freight_load_status(
  p_freight_load_id uuid,
  p_status text
)
returns table(
  id uuid,
  status text,
  driver_id uuid,
  in_transit_at timestamptz,
  delivered_at timestamptz
)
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
  v_vehicle public.driver_vehicles%rowtype;
  v_event_type text;
begin
  if v_actor_id is null then
    raise exception 'Authentication required' using errcode='42501';
  end if;

  if p_status not in ('at_pickup','in_transit','delivered') then
    raise exception 'Invalid freight load status' using errcode='22023';
  end if;

  select u.user_type::text,u.email_verified
    into v_user_type,v_email_verified
  from public.users u
  where u.id=v_actor_id;

  if v_user_type is distinct from 'motorista'
    and not public.has_role(v_actor_id,'admin'::public.app_role) then
    raise exception 'Only an eligible driver can update a freight load' using errcode='42501';
  end if;

  if v_email_verified is distinct from true then
    raise exception 'A verified email is required to update a freight load' using errcode='42501';
  end if;

  select fl.* into v_load
  from public.freight_loads fl
  where fl.id=p_freight_load_id
  for update;

  if not found then
    raise exception 'Freight load not found' using errcode='P0002';
  end if;

  if v_load.driver_id is distinct from v_actor_id
    and not public.has_role(v_actor_id,'admin'::public.app_role) then
    raise exception 'Only the assigned driver can update this freight load' using errcode='42501';
  end if;

  if p_status='in_transit' then
    if v_load.vehicle_id is null then
      raise exception 'An assigned vehicle is required before transport starts' using errcode='42501';
    end if;
    select dv.* into v_vehicle
    from public.driver_vehicles dv
    where dv.id=v_load.vehicle_id and dv.driver_id=v_load.driver_id
    for update;
    if not found or v_vehicle.verification_status is distinct from 'approved' or v_vehicle.is_active is distinct from true then
      raise exception 'VEHICLE_NOT_APPROVED' using errcode='42501';
    end if;
  end if;

  if v_load.pre_order_id is not null and p_status in ('in_transit','delivered') then
    select po.* into v_order
    from public.pre_orders po
    where po.id=v_load.pre_order_id
    for update;

    if not found then
      raise exception 'Linked order not found' using errcode='P0002';
    end if;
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

  update public.freight_loads as fl
  set status=p_status,
      driver_arrived_at=case when p_status='at_pickup' then coalesce(fl.driver_arrived_at,now()) else fl.driver_arrived_at end,
      driver_pickup_confirmed_at=case when p_status='in_transit' then coalesce(fl.driver_pickup_confirmed_at,now()) else fl.driver_pickup_confirmed_at end,
      in_transit_at=case when p_status='in_transit' then coalesce(fl.in_transit_at,now()) else fl.in_transit_at end,
      delivered_at=case when p_status='delivered' then coalesce(fl.delivered_at,now()) else fl.delivered_at end,
      driver_delivery_confirmed_at=case when p_status='delivered' then coalesce(fl.driver_delivery_confirmed_at,now()) else fl.driver_delivery_confirmed_at end,
      updated_at=now()
  where fl.id=p_freight_load_id
    and fl.driver_id=v_load.driver_id
    and fl.status=v_load.status
  returning fl.* into v_load;

  if not found then
    raise exception 'Freight load status changed concurrently' using errcode='40001';
  end if;

  v_event_type := case p_status
    when 'at_pickup' then 'driver_pickup'
    when 'in_transit' then 'driver_departure'
    when 'delivered' then 'driver_delivery'
  end;

  insert into public.freight_load_events(freight_load_id,actor_id,event_type)
  values(v_load.id,v_actor_id,v_event_type);

  return query
  select v_load.id,v_load.status::text,v_load.driver_id,v_load.in_transit_at,v_load.delivered_at;
end;
$function$;

revoke all on function public.advance_freight_load_status(uuid,text) from public,anon;
grant execute on function public.advance_freight_load_status(uuid,text) to authenticated;
