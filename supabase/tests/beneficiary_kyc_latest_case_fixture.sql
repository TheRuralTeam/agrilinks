create extension if not exists pgcrypto;
DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN EXECUTE 'CREATE ROLE anon NOLOGIN'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN EXECUTE 'CREATE ROLE authenticated NOLOGIN'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN EXECUTE 'CREATE ROLE service_role NOLOGIN'; END IF;
END;
$roles$;

create schema if not exists private;
create schema if not exists auth;

create or replace function auth.uid()
returns uuid language sql stable
as $$ select null::uuid $$;

create table private.identity_verification_events (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null,
  actor_user_id uuid,
  event_type text not null,
  event_metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table private.identity_verification_cases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  status text not null,
  created_at timestamptz not null default now()
);

create table public.marketplace_payout_beneficiaries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  status text not null default 'pending',
  verified_at timestamptz,
  verified_by uuid,
  rejection_reason text,
  updated_at timestamptz not null default now()
);

create table public.p2p_beneficiaries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  status text not null default 'pending',
  availability_status text not null default 'offline',
  updated_at timestamptz not null default now()
);

create table public.p2p_beneficiary_accounts (
  id uuid primary key default gen_random_uuid(),
  beneficiary_id uuid not null,
  active boolean not null default false,
  verified_at timestamptz
);

create table public.marketplace_payouts (
  id uuid primary key default gen_random_uuid(),
  beneficiary_id uuid,
  status text not null,
  failure_reason text,
  updated_at timestamptz not null default now()
);

create table public.payment_authorized_recipients (
  id uuid primary key default gen_random_uuid(),
  custody_verified_at timestamptz,
  custody_created_by uuid,
  custody_verified_by uuid
);
