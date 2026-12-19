-- Remove references to the non-existent public.profiles table from freight proposal RPCs.
-- public.users is the canonical account/profile table in this project.

create or replace function public.get_my_freight_proposals_with_schedule()
returns table(
  id uuid,
  freight_load_id uuid,
  pre_order_id uuid,
  buyer_id uuid,
  supplier_id uuid,
  driver_id uuid,
  driver_display_name text,
  vehicle_display_name text,
  origin_label text,
  destination_label text,
  currency text,
  price numeric,
  route_distance_km double precision,
  pickup_window_start timestamptz,
  status text
)
language plpgsql
security definer
set search_path = ''
as $function$
declare actor_id uuid := auth.uid();
begin
  if actor_id is null then raise exception 'Authentication required'; end if;
  return query
  select proposal.id, proposal.freight_load_id, proposal.pre_order_id,
    proposal.buyer_id, proposal.supplier_id, proposal.driver_id,
    coalesce(nullif(driver_user.full_name, ''), 'Motorista'),
    coalesce(nullif(concat_ws(' ', nullif(vehicle.vehicle_type, ''), nullif(vehicle.make, ''), nullif(vehicle.model, '')), ''), 'Veículo'),
    freight_load.origin_label, freight_load.destination_label, proposal.currency,
    proposal.price, freight_load.route_distance_km::double precision,
    freight_load.pickup_window_start, proposal.status::text
  from public.freight_load_proposals proposal
  join public.freight_loads freight_load on freight_load.id = proposal.freight_load_id
  left join public.driver_vehicles vehicle on vehicle.id = proposal.vehicle_id
  left join public.users driver_user on driver_user.id = proposal.driver_id
  where actor_id in (proposal.driver_id, proposal.buyer_id, proposal.supplier_id)
     or public.is_agrilink_admin()
  order by proposal.created_at desc;
end;
$function$;

create or replace function public.submit_freight_load_proposal(p_freight_load_id uuid, p_vehicle_id uuid, p_price numeric)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor_id uuid := auth.uid();
  load_row public.freight_loads%rowtype;
  proposal_id uuid;
begin
  if actor_id is null then raise exception 'Authentication required'; end if;
  if p_price is null or p_price <= 0 then raise exception 'A freight proposal price must be greater than zero'; end if;
  if not exists (
    select 1 from public.users user_row
    where user_row.id = actor_id
      and lower(user_row.user_type::text) in ('motorista', 'driver', 'transportador', 'transportadora')
  ) then raise exception 'Only a registered driver can submit a freight proposal'; end if;

  select * into load_row from public.freight_loads where id = p_freight_load_id for update;
  if not found or coalesce(load_row.status::text, '') not in ('open', 'available', 'agendado')
     or load_row.driver_id is not null or load_row.pre_order_id is null
     or load_row.buyer_id is null or load_row.supplier_id is null then
    raise exception 'Freight load is no longer available for proposals';
  end if;

  if not exists (
    select 1 from public.pre_orders order_row
    where order_row.id = load_row.pre_order_id and order_row.status = 'accepted'
      and coalesce(order_row.payment_status, 'unpaid') = 'unpaid'
  ) then raise exception 'The order is not eligible for freight proposals'; end if;

  if not exists (
    select 1 from public.driver_vehicles vehicle
    where vehicle.id = p_vehicle_id and vehicle.driver_id = actor_id
      and vehicle.is_active and vehicle.verification_status = 'approved'
      and vehicle.capacity_kg >= load_row.weight_kg and vehicle.brakes_ok
      and vehicle.tires_ok and vehicle.lights_ok and vehicle.body_condition <> 'needs_attention'
      and vehicle.maintenance_valid_until >= current_date
      and vehicle.inspection_valid_until >= current_date
      and vehicle.insurance_valid_until >= current_date
  ) then raise exception 'Choose an approved, valid vehicle with enough capacity'; end if;

  if exists (
    select 1 from public.freight_load_proposals proposal
    where proposal.freight_load_id = load_row.id and proposal.driver_id = actor_id
      and proposal.status in ('pending', 'selected', 'approved')
  ) then raise exception 'You already have an active proposal for this load'; end if;

  insert into public.freight_load_proposals (
    freight_load_id, pre_order_id, buyer_id, supplier_id, driver_id, vehicle_id, price, currency, status
  ) values (
    load_row.id, load_row.pre_order_id, load_row.buyer_id, load_row.supplier_id,
    actor_id, p_vehicle_id, round(p_price, 2), coalesce(nullif(load_row.currency, ''), 'Kz'), 'pending'
  ) returning id into proposal_id;
  return proposal_id;
end;
$function$;

revoke all on function public.get_my_freight_proposals_with_schedule() from public, anon;
grant execute on function public.get_my_freight_proposals_with_schedule() to authenticated;
revoke all on function public.submit_freight_load_proposal(uuid, uuid, numeric) from public, anon;
grant execute on function public.submit_freight_load_proposal(uuid, uuid, numeric) to authenticated;
