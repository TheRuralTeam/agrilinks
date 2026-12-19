-- Reconcile persisted milestones for negotiations already in progress.
-- Historical timestamps are restored only from existing operational events/evidence.
begin;

update public.freight_loads fl
set
  driver_arrived_at = coalesce(
    fl.driver_arrived_at,
    (select min(e.created_at) from public.freight_load_events e
     where e.freight_load_id = fl.id and e.event_type = 'driver_pickup')
  ),
  supplier_handover_confirmed_at = coalesce(
    fl.supplier_handover_confirmed_at,
    (select min(e.created_at) from public.freight_load_events e
     where e.freight_load_id = fl.id and e.event_type = 'supplier_handover'),
    (select min(h.supplier_submitted_at) from public.freight_handover_evidence h
     where h.freight_load_id = fl.id)
  ),
  driver_pickup_confirmed_at = coalesce(
    fl.driver_pickup_confirmed_at,
    (select min(e.created_at) from public.freight_load_events e
     where e.freight_load_id = fl.id and e.event_type = 'driver_departure'),
    (select min(h.driver_acknowledged_at) from public.freight_handover_evidence h
     where h.freight_load_id = fl.id)
  ),
  in_transit_at = coalesce(
    fl.in_transit_at,
    (select min(e.created_at) from public.freight_load_events e
     where e.freight_load_id = fl.id and e.event_type = 'driver_departure')
  ),
  driver_delivery_confirmed_at = coalesce(
    fl.driver_delivery_confirmed_at,
    (select min(e.created_at) from public.freight_load_events e
     where e.freight_load_id = fl.id and e.event_type = 'driver_delivery')
  ),
  delivered_at = coalesce(
    fl.delivered_at,
    (select min(e.created_at) from public.freight_load_events e
     where e.freight_load_id = fl.id and e.event_type = 'driver_delivery')
  ),
  updated_at = now()
where
  (fl.driver_arrived_at is null and exists (
    select 1 from public.freight_load_events e
    where e.freight_load_id = fl.id and e.event_type = 'driver_pickup'
  ))
  or (fl.supplier_handover_confirmed_at is null and (
    exists (select 1 from public.freight_load_events e
      where e.freight_load_id = fl.id and e.event_type = 'supplier_handover')
    or exists (select 1 from public.freight_handover_evidence h
      where h.freight_load_id = fl.id)
  ))
  or (fl.driver_pickup_confirmed_at is null and (
    exists (select 1 from public.freight_load_events e
      where e.freight_load_id = fl.id and e.event_type = 'driver_departure')
    or exists (select 1 from public.freight_handover_evidence h
      where h.freight_load_id = fl.id and h.driver_acknowledged_at is not null)
  ))
  or (fl.in_transit_at is null and exists (
    select 1 from public.freight_load_events e
    where e.freight_load_id = fl.id and e.event_type = 'driver_departure'
  ))
  or (fl.driver_delivery_confirmed_at is null and exists (
    select 1 from public.freight_load_events e
    where e.freight_load_id = fl.id and e.event_type = 'driver_delivery'
  ))
  or (fl.delivered_at is null and exists (
    select 1 from public.freight_load_events e
    where e.freight_load_id = fl.id and e.event_type = 'driver_delivery'
  ));

create or replace function public.guard_freight_handover_requires_driver_arrival()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_load public.freight_loads%rowtype;
begin
  select fl.* into v_load
  from public.freight_loads fl
  where fl.id = new.freight_load_id
  for update;

  if not found
    or v_load.status is distinct from 'at_pickup'
    or v_load.driver_arrived_at is null
    or v_load.supplier_id is distinct from new.supplier_id
    or v_load.driver_id is distinct from new.driver_id
    or v_load.vehicle_id is distinct from new.vehicle_id then
    raise exception 'DRIVER_ARRIVAL_REQUIRED_BEFORE_SUPPLIER_HANDOVER'
      using errcode = '42501';
  end if;

  if v_load.pre_order_id is not null and not exists (
    select 1 from public.pre_orders po
    where po.id = v_load.pre_order_id
      and po.payment_status = 'paid'
  ) then
    raise exception 'ORDER_PAYMENT_REQUIRED_BEFORE_SUPPLIER_HANDOVER'
      using errcode = '42501';
  end if;

  if v_load.pre_order_id is not null
    and v_load.driver_quote_status is distinct from 'approved' then
    raise exception 'BUYER_FREIGHT_APPROVAL_REQUIRED_BEFORE_SUPPLIER_HANDOVER'
      using errcode = '42501';
  end if;

  return new;
end;
$function$;

drop trigger if exists trg_guard_freight_handover_requires_driver_arrival
  on public.freight_handover_evidence;
create trigger trg_guard_freight_handover_requires_driver_arrival
before insert on public.freight_handover_evidence
for each row execute function public.guard_freight_handover_requires_driver_arrival();

revoke all on function public.guard_freight_handover_requires_driver_arrival()
  from public, anon, authenticated;

create or replace function public.get_freight_journey_states(p_freight_load_ids uuid[])
returns table (
  freight_load_id uuid,
  order_accepted boolean,
  payment_confirmed boolean,
  pickup_ready boolean,
  driver_arrived boolean,
  supplier_handover boolean,
  driver_pickup boolean,
  in_transit boolean,
  delivery_evidence boolean,
  buyer_receipt boolean,
  payment_status text,
  driver_quote_status text,
  load_status text
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  return query
  select
    fl.id,
    (
      fl.accepted_at is not null
      or fl.status in ('accepted', 'at_pickup', 'in_transit', 'delivered')
      or po.status in ('accepted', 'completed')
      or exists (
        select 1 from public.freight_load_events e
        where e.freight_load_id = fl.id and e.event_type = 'accepted'
      )
    ),
    (fl.pre_order_id is null or po.payment_status = 'paid'),
    (
      (
        fl.accepted_at is not null
        or fl.status in ('accepted', 'at_pickup', 'in_transit', 'delivered')
        or po.status in ('accepted', 'completed')
      )
      and (fl.pre_order_id is null or po.payment_status = 'paid')
      and (fl.driver_quote_status = 'approved' or fl.pre_order_id is null)
      and exists (
        select 1
        from public.driver_vehicles dv
        where dv.id = fl.vehicle_id
          and dv.driver_id = fl.driver_id
          and dv.verification_status = 'approved'
          and dv.is_active is true
      )
    ),
    (
      fl.driver_arrived_at is not null
      or fl.status in ('at_pickup', 'in_transit', 'delivered')
      or exists (
        select 1 from public.freight_load_events e
        where e.freight_load_id = fl.id and e.event_type = 'driver_pickup'
      )
    ),
    (
      fl.supplier_handover_confirmed_at is not null
      or exists (
        select 1 from public.freight_handover_evidence he
        where he.freight_load_id = fl.id
          and he.supplier_submitted_at is not null
      )
      or exists (
        select 1 from public.freight_load_events e
        where e.freight_load_id = fl.id and e.event_type = 'supplier_handover'
      )
    ),
    (
      fl.driver_pickup_confirmed_at is not null
      or exists (
        select 1 from public.freight_handover_evidence he
        where he.freight_load_id = fl.id
          and he.driver_id = fl.driver_id
          and he.driver_acknowledged_at is not null
      )
      or exists (
        select 1 from public.freight_load_events e
        where e.freight_load_id = fl.id and e.event_type = 'driver_departure'
      )
    ),
    (
      fl.in_transit_at is not null
      or fl.status in ('in_transit', 'delivered')
      or exists (
        select 1 from public.freight_load_events e
        where e.freight_load_id = fl.id and e.event_type = 'driver_departure'
      )
    ),
    exists (
      select 1 from public.freight_delivery_evidence de
      where de.freight_load_id = fl.id
        and de.driver_id = fl.driver_id
    ),
    fl.buyer_receipt_confirmed_at is not null,
    po.payment_status,
    fl.driver_quote_status,
    fl.status
  from public.freight_loads fl
  left join public.pre_orders po on po.id = fl.pre_order_id
  where fl.id = any(coalesce(p_freight_load_ids, array[]::uuid[]))
    and (
      auth.uid() in (fl.driver_id, fl.supplier_id, fl.buyer_id, fl.created_by)
      or exists (
        select 1 from public.pre_orders buyer_order
        where buyer_order.id = fl.pre_order_id
          and buyer_order.user_id = auth.uid()
      )
      or public.has_role(auth.uid(), 'admin'::public.app_role)
      or public.is_agrilink_admin()
    );
end;
$function$;

revoke all on function public.get_freight_journey_states(uuid[]) from public, anon;
grant execute on function public.get_freight_journey_states(uuid[]) to authenticated;

commit;
