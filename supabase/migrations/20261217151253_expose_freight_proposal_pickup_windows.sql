
create or replace function public.get_my_freight_proposals_with_schedule()
returns table(
 id uuid,freight_load_id uuid,pre_order_id uuid,buyer_id uuid,supplier_id uuid,driver_id uuid,vehicle_id uuid,
 driver_display_name text,vehicle_display_name text,product_name text,weight_kg numeric,origin_label text,destination_label text,
 currency text,price numeric,price_method text,route_distance_km numeric,route_duration_minutes integer,
 resolved_origin_lat double precision,resolved_origin_lng double precision,resolved_destination_lat double precision,resolved_destination_lng double precision,
 snapped_origin_lat double precision,snapped_origin_lng double precision,snapped_destination_lat double precision,snapped_destination_lng double precision,
 driver_commitment_confirmed_at timestamptz,revision integer,status text,selected_at timestamptz,supplier_responded_at timestamptz,
 created_at timestamptz,updated_at timestamptz,pickup_window_start timestamptz,pickup_window_end timestamptz
)
language sql stable set search_path=''
as $$
 select proposal.id,proposal.freight_load_id,proposal.pre_order_id,proposal.buyer_id,proposal.supplier_id,proposal.driver_id,proposal.vehicle_id,
  proposal.driver_display_name,proposal.vehicle_display_name,proposal.product_name,proposal.weight_kg,proposal.origin_label,proposal.destination_label,
  proposal.currency,proposal.price,proposal.price_method,proposal.route_distance_km,proposal.route_duration_minutes,
  proposal.resolved_origin_lat,proposal.resolved_origin_lng,proposal.resolved_destination_lat,proposal.resolved_destination_lng,
  proposal.snapped_origin_lat,proposal.snapped_origin_lng,proposal.snapped_destination_lat,proposal.snapped_destination_lng,
  proposal.driver_commitment_confirmed_at,proposal.revision,proposal.status,proposal.selected_at,proposal.supplier_responded_at,
  proposal.created_at,proposal.updated_at,proposal.pickup_window_start,proposal.pickup_window_end
 from public.freight_load_proposals proposal
 where (select auth.uid()) is not null and (
  proposal.buyer_id=(select auth.uid()) or proposal.driver_id=(select auth.uid())
  or (proposal.supplier_id=(select auth.uid()) and (
    proposal.status in ('selected','approved','rejected','legacy_assigned')
    or (proposal.status='superseded' and proposal.supplier_responded_at is not null)
  )) or public.is_agrilink_admin()
 )
 order by proposal.created_at desc,proposal.id;
$$;
revoke all on function public.get_my_freight_proposals_with_schedule() from public,anon;
grant execute on function public.get_my_freight_proposals_with_schedule() to authenticated;
