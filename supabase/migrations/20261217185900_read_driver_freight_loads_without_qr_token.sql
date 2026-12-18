begin;

grant select (
  id,
  product_name,
  weight_kg,
  origin_label,
  destination_label,
  pickup_date,
  pickup_window_start,
  pickup_window_end,
  expected_arrival_at,
  origin_lat,
  origin_lng,
  destination_lat,
  destination_lng,
  offered_price,
  currency,
  status,
  route_distance_km,
  route_duration_minutes,
  driver_id,
  supplier_handover_confirmed_at,
  driver_pickup_confirmed_at,
  driver_delivery_confirmed_at,
  buyer_receipt_confirmed_at,
  accepted_at
) on table public.freight_loads to authenticated;

create or replace view public.driver_freight_loads as
select
  id,
  product_name,
  weight_kg,
  origin_label,
  destination_label,
  pickup_date,
  pickup_window_start,
  pickup_window_end,
  expected_arrival_at,
  origin_lat,
  origin_lng,
  destination_lat,
  destination_lng,
  offered_price,
  currency,
  status,
  route_distance_km,
  route_duration_minutes,
  driver_id,
  supplier_handover_confirmed_at,
  driver_pickup_confirmed_at,
  driver_delivery_confirmed_at,
  buyer_receipt_confirmed_at,
  accepted_at
from public.freight_loads;

alter view public.driver_freight_loads
  set (security_invoker = true);

revoke all on table public.driver_freight_loads from public, anon, authenticated;
grant select on table public.driver_freight_loads to authenticated;

notify pgrst, 'reload schema';

commit;
