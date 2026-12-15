-- Keep freight load data readable by authorized participants while hiding
-- the QR capability token from direct PostgREST/table reads.
begin;

-- This column is consumed by the restricted column grant below and by the
-- supplier handover lifecycle migration. Keep the replay self-contained even
-- when an older baseline did not create it yet.
alter table public.freight_loads
  add column if not exists driver_pickup_confirmed_at timestamptz;

revoke all on table public.freight_loads from anon, public;
revoke select on table public.freight_loads from authenticated;
revoke select (qr_token) on table public.freight_loads from authenticated;

grant select (
  id,
  buyer_id,
  buyer_quote_approved,
  buyer_receipt_confirmed_at,
  contract_id,
  created_at,
  created_by,
  currency,
  delivered_at,
  destination_label,
  destination_lat,
  destination_lng,
  driver_arrived_at,
  driver_commitment_confirmed_at,
  driver_delivery_confirmed_at,
  driver_id,
  driver_offered_price,
  driver_pickup_confirmed_at,
  driver_price_method,
  driver_quote_status,
  in_transit_at,
  notes,
  offered_price,
  order_id,
  origin_label,
  origin_lat,
  origin_lng,
  pickup_date,
  pre_order_id,
  product_id,
  product_name,
  route_distance_km,
  route_duration_minutes,
  status,
  supplier_handover_confirmed_at,
  supplier_id,
  supplier_quote_approved,
  updated_at,
  vehicle_id,
  weight_kg
) on public.freight_loads to authenticated;

create or replace function public.get_freight_load_qr_details_by_id(p_freight_load_id uuid)
returns table (
  id uuid,
  display_id text,
  product_name text,
  weight_kg numeric,
  origin_label text,
  destination_label text,
  pickup_date date,
  offered_price numeric,
  currency text,
  status text,
  notes text,
  route_distance_km numeric,
  route_duration_minutes integer,
  pre_order_id uuid,
  order_display_id text,
  order_status text,
  payment_status text,
  buyer_name text,
  buyer_phone text,
  driver_name text,
  driver_phone text
)
language plpgsql
security definer
set search_path = ''
as $qr$
declare
  v_qr_token text;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  select fl.qr_token into v_qr_token
  from public.freight_loads fl
  where fl.id = p_freight_load_id;

  if not found or v_qr_token is null then
    raise exception 'FREIGHT_LOAD_NOT_FOUND' using errcode = 'P0002';
  end if;

  return query
  select d.id,d.display_id,d.product_name,d.weight_kg,d.origin_label,d.destination_label,
         d.pickup_date,d.offered_price,d.currency,d.status,d.notes,d.route_distance_km,
         d.route_duration_minutes,d.pre_order_id,d.order_display_id,d.order_status,
         d.payment_status,d.buyer_name,d.buyer_phone,d.driver_name,d.driver_phone
  from public.get_freight_load_qr_details(v_qr_token) d;
end;
$qr$;

revoke all on function public.get_freight_load_qr_details_by_id(uuid) from public, anon;
grant execute on function public.get_freight_load_qr_details_by_id(uuid) to authenticated;

comment on function public.get_freight_load_qr_details_by_id(uuid) is
  'Returns participant-authorized freight QR details by load ID without disclosing the QR capability token.';

commit;
