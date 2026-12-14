create extension if not exists pgcrypto;
create schema if not exists auth;
create schema if not exists private;
create schema if not exists storage;
create table if not exists storage.buckets(
  id text primary key,name text not null,public boolean not null default false,
  file_size_limit bigint,allowed_mime_types text[]
);
create table if not exists storage.objects(
  id uuid primary key default gen_random_uuid(),bucket_id text not null references storage.buckets(id),
  name text not null,unique(bucket_id,name)
);
alter table storage.objects enable row level security;

do $roles$
begin
  if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin; end if;
end;
$roles$;

create table auth.users(
  id uuid primary key,
  aud text,
  role text,
  email text,
  encrypted_password text,
  email_confirmed_at timestamptz,
  raw_app_meta_data jsonb not null default '{}'::jsonb,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function auth.uid()
returns uuid language sql stable
as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create or replace function auth.role()
returns text language sql stable
as $$ select nullif(current_setting('request.jwt.claim.role',true),'') $$;

create type public.admin_permission as enum ('manage_payments');
create table public.admin_permissions(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  permission public.admin_permission not null,
  granted_by uuid references auth.users(id),
  granted_at timestamptz default now(),
  unique(user_id,permission)
);
create or replace function public.has_admin_permission(_user_id uuid,_permission public.admin_permission)
returns boolean language sql stable security definer set search_path=''
as $$ select auth.uid()=_user_id and exists(select 1 from public.admin_permissions p where p.user_id=_user_id and p.permission=_permission) $$;
create or replace function public.assert_payment_admin()
returns void language plpgsql stable set search_path=''
as $$
begin
 if auth.uid() is null or not public.has_admin_permission(auth.uid(),'manage_payments'::public.admin_permission) then
  raise exception 'PAYMENT_ADMIN_REQUIRED' using errcode='42501';
 end if;
end;
$$;

create table public.payment_authorized_recipients(
  id uuid primary key default gen_random_uuid(),
  display_name text not null,
  channel text not null,
  account_identifier text not null,
  account_holder text not null,
  bank_name text,
  currency text not null default 'AOA',
  active boolean not null default false,
  verified_at timestamptz,
  verified_by uuid references auth.users(id),
  created_by uuid references auth.users(id),
  activated_by uuid references auth.users(id),
  updated_by uuid references auth.users(id),
  max_amount numeric,
  sort_order integer not null default 100,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  custody_model text not null default 'unverified',
  custody_owner_legal_name text,
  custody_partner_name text,
  custody_principal_legal_name text,
  custody_authorization_reference text,
  custody_created_by uuid references auth.users(id),
  custody_verified_by uuid references auth.users(id),
  custody_verified_at timestamptz,
  constraint payment_authorized_recipients_custody_model_check
    check(custody_model in ('unverified','agrilink_account','licensed_partner','authorized_representative')),
  constraint payment_authorized_recipients_custody_identity_check check(
    (custody_model='unverified' and custody_verified_at is null)
    or (custody_model='agrilink_account' and nullif(btrim(custody_owner_legal_name),'') is not null and nullif(btrim(custody_authorization_reference),'') is not null)
    or (custody_model='licensed_partner' and nullif(btrim(custody_owner_legal_name),'') is not null and nullif(btrim(custody_partner_name),'') is not null and nullif(btrim(custody_authorization_reference),'') is not null)
    or (custody_model='authorized_representative' and nullif(btrim(custody_owner_legal_name),'') is not null and nullif(btrim(custody_principal_legal_name),'') is not null and nullif(btrim(custody_authorization_reference),'') is not null)
  ),
  constraint payment_authorized_recipients_custody_review_separation_check check(
    (custody_verified_at is null and custody_verified_by is null)
    or (custody_verified_at is not null and custody_created_by is not null and custody_verified_by is not null and custody_verified_by is distinct from custody_created_by)
  )
);
create table public.audit_logs(
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id),
  action text not null,
  event_type text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

insert into auth.users(id,aud,role,email,encrypted_password,email_confirmed_at)
values
 ('70000000-0000-4000-8000-000000000001','authenticated','authenticated','legacy-custody-creator@test.agrilink','synthetic-only',now()),
 ('70000000-0000-4000-8000-000000000002','authenticated','authenticated','legacy-custody-reviewer@test.agrilink','synthetic-only',now());

insert into public.payment_authorized_recipients(
  display_name,channel,account_identifier,account_holder,bank_name,currency,active,
  custody_model,custody_owner_legal_name,custody_authorization_reference,
  custody_created_by,custody_verified_by,custody_verified_at
) values (
  'Legacy approved custody QA','bank_transfer','QA-LEGACY-CUSTODY-001',
  'AgriLink - Comércio e Prestação de Serviços','BFA','AOA',true,
  'agrilink_account','AgriLink - Comércio e Prestação de Serviços','QA-LEGACY-AUTH-REF',
  '70000000-0000-4000-8000-000000000001','70000000-0000-4000-8000-000000000002',
  '2026-12-01 10:00:00+00'
);

