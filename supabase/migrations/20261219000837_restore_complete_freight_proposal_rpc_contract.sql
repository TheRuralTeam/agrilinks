-- Restore the complete proposal payload consumed by freightProposalService.ts.
-- Keep the result scoped to the authenticated buyer, supplier, driver, or AgriLink admin.

drop function if exists public.get_my_freight_proposals_with_schedule();

create function public.get_my_freight_proposals_with_schedule()
returns table (
  id uuid,
  freight_load_id uuid,
  pre_order_id uuid,
  buyer_id uuid,
  supplier_id uuid,
  driver_id uuid,
  vehicle_id uuid,
  driver_display_name text,
  vehicle_display_name text,
  product_name text,
  weight_kg numeric,
  origin_label text,
  destination_label text,
  currency text,
  price numeric,
  price_method text,
  route_distance_km numeric,
  route_duration_minutes integer,
  pickup_window_start timestamptz,
  pickup_window_end timestamptz,
  revision integer,
  status text,
  selected_at timestamptz,
  supplier_responded_at timestamptz,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor_id uuid := auth.uid();
begin
  if actor_id is null then
    raise exception 'Authentication required';
  end if;

  return query
  select
    p.id,
    p.freight_load_id,
    p.pre_order_id,
    p.buyer_id,
    p.supplier_id,
    p.driver_id,
    p.vehicle_id,
    coalesce(nullif(p.driver_display_name, ''), nullif(u.full_name, ''), 'Motorista'),
    coalesce(nullif(p.vehicle_display_name, ''), nullif(concat_ws(' ', v.vehicle_type, v.make, v.model), ''), 'Veículo'),
    p.product_name,
    p.weight_kg,
    p.origin_label,
    p.destination_label,
    p.currency,
    p.price,
    p.price_method,
    p.route_distance_km,
    p.route_duration_minutes,
    p.pickup_window_start,
    p.pickup_window_end,
    p.revision,
    p.status,
    p.selected_at,
    p.supplier_responded_at,
    p.created_at
  from public.freight_load_proposals p
  left join public.users u on u.id = p.driver_id
  left join public.driver_vehicles v on v.id = p.vehicle_id
  where actor_id in (p.driver_id, p.buyer_id, p.supplier_id)
     or public.is_agrilink_admin()
  order by p.created_at desc;
end;
$function$;

revoke all on function public.get_my_freight_proposals_with_schedule() from public, anon;
grant execute on function public.get_my_freight_proposals_with_schedule() to authenticated;
