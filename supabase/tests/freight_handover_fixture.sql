create extension if not exists pgcrypto;
do $roles$
begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
end
$roles$;
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as
$uid$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $uid$;
grant usage on schema auth to authenticated, anon;
create schema if not exists storage;
create or replace function storage.foldername(p_name text) returns text[]
language sql immutable as $folders$
 select (string_to_array(p_name,'/'))[1:greatest(array_length(string_to_array(p_name,'/'),1)-1,0)]
$folders$;
create type public.app_role as enum ('admin','support_agent','motorista','agricultor','comprador');
create table public.users(id uuid primary key,user_type text not null default 'motorista',email_verified boolean not null default true);
create or replace function public.has_role(p_user_id uuid,p_role public.app_role) returns boolean language sql stable as $has_role$ select false $has_role$;
create table public.driver_vehicles(
 id uuid primary key,driver_id uuid not null,verification_status text not null,is_active boolean not null default true
);
create table public.pre_orders(id uuid primary key,payment_status text not null);
create table public.freight_loads(
 id uuid primary key,created_by uuid,driver_id uuid,supplier_id uuid,buyer_id uuid,
 vehicle_id uuid,pre_order_id uuid,driver_quote_status text,status text not null,
 supplier_handover_confirmed_at timestamptz,driver_pickup_confirmed_at timestamptz,
 in_transit_at timestamptz,driver_delivery_confirmed_at timestamptz,buyer_receipt_confirmed_at timestamptz,
 driver_commitment_confirmed_at timestamptz,driver_arrived_at timestamptz,
 accepted_at timestamptz,delivered_at timestamptz,created_at timestamptz default now(),updated_at timestamptz default now(),
 weight_kg numeric,origin_label text,destination_label text,origin_lat double precision,origin_lng double precision,
 destination_lat double precision,destination_lng double precision,pickup_date date,offered_price numeric,
 currency text,notes text,product_name text,product_id uuid,order_id uuid,contract_id uuid,
 route_distance_km numeric,route_duration_minutes integer,buyer_quote_approved boolean,supplier_quote_approved boolean,
 driver_offered_price numeric,driver_price_method text
);
create table public.freight_load_events(
 id bigint generated always as identity primary key,freight_load_id uuid not null,actor_id uuid not null,
 event_type text not null check(event_type in ('supplier_handover','driver_departure','driver_pickup','driver_delivery','buyer_received','accepted')),
 created_at timestamptz not null default now()
);
create table public.order_transaction_events(
 id uuid primary key default gen_random_uuid(),pre_order_id uuid,order_id uuid,freight_load_id uuid,
 event_type text not null,from_status text,to_status text,actor_id uuid,metadata jsonb not null default '{}',
 created_at timestamptz not null default now()
);
create table public.freight_load_location_history(
 id uuid primary key default gen_random_uuid(),freight_load_id uuid not null,
 latitude double precision not null,longitude double precision not null,accuracy_m double precision,
 speed_mps double precision,heading_deg double precision,recorded_at timestamptz not null default now(),
 client_sample_id uuid
);
create table public.freight_load_locations(
 freight_load_id uuid primary key,latitude double precision not null,longitude double precision not null,
 accuracy_m double precision,speed_mps double precision,heading_deg double precision,
 recorded_at timestamptz not null default now(),sampled_at timestamptz not null default now()
);
create table storage.buckets(
 id text primary key,name text not null,public boolean not null default false,
 file_size_limit bigint,allowed_mime_types text[]
);
create table storage.objects(
 id uuid primary key default gen_random_uuid(),bucket_id text not null,name text not null,owner_id uuid
);
alter table storage.objects enable row level security;
grant usage on schema storage to authenticated;
grant select on public.freight_loads to authenticated;
grant insert,select on storage.objects to authenticated;
create or replace function public.is_agrilink_admin() returns boolean language sql stable as $admin$ select false $admin$;
create or replace function public.confirm_supplier_handover(p_freight_load_id uuid) returns uuid language sql as $legacy$ select p_freight_load_id $legacy$;
grant execute on function public.confirm_supplier_handover(uuid) to authenticated;
create or replace function public.confirm_freight_handover(p_freight_load_id uuid) returns void language plpgsql security definer as $legacy$ begin update public.freight_loads set supplier_handover_confirmed_at=now() where id=p_freight_load_id; end; $legacy$;
grant execute on function public.confirm_freight_handover(uuid) to authenticated;
