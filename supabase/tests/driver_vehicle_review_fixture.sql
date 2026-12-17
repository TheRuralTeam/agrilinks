create extension if not exists pgcrypto;
do $roles$
begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
 if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
end
$roles$;
create schema if not exists auth;
create table auth.users(id uuid primary key);
create or replace function auth.uid() returns uuid language sql stable as
$$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create table public.users(id uuid primary key,user_type text not null);
create or replace function public.is_agrilink_admin() returns boolean language sql stable as
$fn$ select coalesce(current_setting('test.is_admin',true),'false')='true' $fn$;
create type public.admin_permission as enum ('manage_users');
create or replace function public.has_admin_permission(_user_id uuid, _permission public.admin_permission)
returns boolean language sql stable as
$fn$ select _user_id = auth.uid() and coalesce(current_setting('test.is_admin',true),'false')='true' $fn$;
create or replace function public.is_root_admin(_user_id uuid)
returns boolean language sql stable as
$fn$ select _user_id = auth.uid() and coalesce(current_setting('test.is_admin',true),'false')='true' $fn$;
create schema if not exists storage;
create table storage.buckets(id text primary key,name text not null,public boolean not null default false,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text not null,name text not null);
create or replace function storage.foldername(p_name text) returns text[] language sql immutable as
$$ select string_to_array(regexp_replace(p_name,'/[^/]+$',''),'/') $$;
create table public.driver_vehicles(
 id uuid primary key default gen_random_uuid(),
 driver_id uuid not null references public.users(id),
 vehicle_type text not null,make text not null,model text not null,plate_number text not null,color text not null,
 manufacture_year integer,capacity_kg numeric not null,condition_notes text not null,
 brakes_ok boolean not null,tires_ok boolean not null,lights_ok boolean not null,body_condition text not null,
 registration_document_number text,inspection_valid_until date,insurance_valid_until date,maintenance_valid_until date,
 verification_status text not null default 'pending_review',is_active boolean not null default true,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create or replace function public.accept_freight_load(p_freight_load_id uuid,p_vehicle_id uuid,p_driver_commitment_confirmed boolean)
returns uuid language plpgsql as $$
declare v public.driver_vehicles%rowtype;
begin
 select dv.* into v from public.driver_vehicles dv
 where dv.id=p_vehicle_id and dv.verification_status <> 'rejected';
 return v.id;
end $$;
