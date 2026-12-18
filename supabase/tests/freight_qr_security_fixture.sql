do $roles$
begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
end
$roles$;
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as
$uid$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $uid$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;

create table public.freight_loads(
 id uuid primary key, buyer_id uuid, buyer_quote_approved boolean,
 buyer_receipt_confirmed_at timestamptz, contract_id uuid, created_at timestamptz,
 created_by uuid, currency text, delivered_at timestamptz, accepted_at timestamptz, destination_label text,
 destination_lat double precision, destination_lng double precision, driver_arrived_at timestamptz,
 driver_commitment_confirmed_at timestamptz, driver_delivery_confirmed_at timestamptz,
 driver_id uuid, driver_offered_price numeric, driver_pickup_confirmed_at timestamptz,
 driver_price_method text, driver_quote_status text, in_transit_at timestamptz, notes text,
 offered_price numeric, order_id uuid, origin_label text, origin_lat double precision,
 origin_lng double precision, pickup_date date, pickup_window_start timestamptz,
 pickup_window_end timestamptz, expected_arrival_at timestamptz,
 pre_order_id uuid, product_id uuid,
 product_name text, qr_token text, route_distance_km numeric, route_duration_minutes integer,
 status text, supplier_handover_confirmed_at timestamptz, supplier_id uuid,
 supplier_quote_approved boolean, updated_at timestamptz, vehicle_id uuid, weight_kg numeric
);
alter table public.freight_loads enable row level security;
create policy "Test authorized freight reads"
on public.freight_loads
for select to authenticated
using (
 driver_id = auth.uid()
 or (driver_id is null and status in ('available', 'open', 'agendado'))
);

create or replace function public.get_freight_load_qr_details(p_qr_token text)
returns table (
 id uuid,display_id text,product_name text,weight_kg numeric,origin_label text,destination_label text,
 pickup_date date,offered_price numeric,currency text,status text,notes text,
 route_distance_km numeric,route_duration_minutes integer,pre_order_id uuid,
 order_display_id text,order_status text,payment_status text,buyer_name text,buyer_phone text,
 driver_name text,driver_phone text
)
language sql stable
as $qr_details$
 select fl.id,left(fl.id::text,8),fl.product_name,fl.weight_kg,fl.origin_label,fl.destination_label,
        fl.pickup_date,fl.offered_price,fl.currency,fl.status,fl.notes,fl.route_distance_km,
        fl.route_duration_minutes,fl.pre_order_id,null::text,null::text,null::text,
        null::text,null::text,null::text,null::text
 from public.freight_loads fl
 where fl.qr_token=p_qr_token
   and auth.uid() in (fl.created_by,fl.driver_id,fl.supplier_id,fl.buyer_id)
$qr_details$;
