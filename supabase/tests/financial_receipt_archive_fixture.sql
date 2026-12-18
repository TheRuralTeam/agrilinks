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
create schema if not exists storage;
create table storage.buckets(id text primary key,name text not null,public boolean not null default false,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text not null,name text not null);
create or replace function storage.foldername(p_name text) returns text[] language sql immutable as
$$ select string_to_array(regexp_replace(p_name,'/[^/]+$',''),'/') $$;
create table public.users(id uuid primary key,full_name text,user_type text);
create table public.p2p_beneficiaries(id uuid primary key,user_id uuid not null,status text,verification_level integer);
create table public.p2p_manual_bank_configuration(singleton boolean primary key,enabled boolean not null default false);
create table public.p2p_beneficiary_accounts(
 id uuid primary key,beneficiary_id uuid not null,channel text,account_identifier text,account_holder text,
 currency character(3),instructions text,max_amount numeric,active boolean,verified_at timestamptz
);
create table public.p2p_orders(
 id uuid primary key,buyer_id uuid not null,pre_order_id uuid,beneficiary_id uuid not null,
 beneficiary_account_id uuid,amount numeric not null,currency character(3) not null,
 payment_channel text,status text,transfer_reference text,expires_at timestamptz,
 created_at timestamptz not null default now()
);
create table public.pre_orders(id uuid primary key,product_id uuid,user_id uuid);
create table public.products(id uuid primary key,user_id uuid);
create table public.payment_intents(
 id uuid primary key,pre_order_id uuid,status text,purpose text,financial_snapshot jsonb,user_id uuid
);
create table public.authorized_payment_reconciliations(
 id uuid primary key,payment_intent_id uuid,buyer_id uuid,reviewer_id uuid,
 buyer_transfer_reference text,bank_credit_reference text,credited_amount numeric,
 currency character(3),recipient_id uuid,credited_at timestamptz,evidence_reference text,
 reviewer_note text,reconciled_at timestamptz
);
create table public.marketplace_payout_beneficiaries(
 id uuid primary key,user_id uuid,channel text,account_holder text,masked_account_label text,currency character(3)
);
create table public.payment_allocations(id uuid primary key,payment_intent_id uuid);
create table public.marketplace_payouts(
 id uuid primary key,payment_allocation_id uuid,recipient_user_id uuid,payout_type text,amount numeric,
 currency character(3),status text,provider_reference text,payout_reference text,proof_url text,
 failure_reason text,paid_at timestamptz,paid_by uuid,created_at timestamptz default now(),
 updated_at timestamptz default now(),beneficiary_id uuid
);
create or replace function public.is_agrilink_admin() returns boolean language sql stable as
$$ select coalesce(current_setting('test.is_admin',true),'false')='true' $$;
create or replace function public.can_view_agri_finance() returns boolean language sql stable as
$$ select coalesce(current_setting('test.finance_access',true),'false')='true' $$;
create or replace function public.p2p_actor_can_view_order(p_order_id uuid,p_user_id uuid) returns boolean
language sql stable as
$$ select p_user_id=auth.uid() and exists(select 1 from public.p2p_orders o where o.id=p_order_id and (o.buyer_id=p_user_id or exists(select 1 from public.p2p_beneficiaries b where b.id=o.beneficiary_id and b.user_id=p_user_id))) $$;
create or replace function public.get_p2p_transaction_receipt(p_p2p_order_id uuid) returns jsonb
language sql stable as $$ select jsonb_build_object('receipt_number','AGR-P2P-TEST','operation',jsonb_build_object('id',p_p2p_order_id)) $$;
