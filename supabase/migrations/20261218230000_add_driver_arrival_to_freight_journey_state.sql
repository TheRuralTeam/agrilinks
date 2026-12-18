-- Expose the driver's actual arrival as a distinct, server-derived journey milestone.
-- Read-only projection: no operational state is changed by this RPC.
begin;

drop function if exists public.get_freight_journey_states(uuid[]);

create function public.get_freight_journey_states(p_freight_load_ids uuid[])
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
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  return query
  select
    fl.id,
    (fl.accepted_at is not null
      or fl.status in ('accepted', 'at_pickup', 'in_transit', 'delivered')
      or po.status in ('accepted', 'completed')),
    (fl.pre_order_id is null or po.payment_status = 'paid'),
    (
      (fl.accepted_at is not null
        or fl.status in ('accepted', 'at_pickup', 'in_transit', 'delivered')
        or po.status in ('accepted', 'completed'))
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
    ),
    exists (
      select 1 from public.freight_handover_evidence he
      where he.freight_load_id = fl.id
        and he.supplier_submitted_at is not null
    ),
    exists (
      select 1 from public.freight_handover_evidence he
      where he.freight_load_id = fl.id
        and he.driver_id = fl.driver_id
        and he.driver_acknowledged_at is not null
    ),
    fl.in_transit_at is not null,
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
$$;

revoke all on function public.get_freight_journey_states(uuid[]) from public, anon;
grant execute on function public.get_freight_journey_states(uuid[]) to authenticated;

commit;
