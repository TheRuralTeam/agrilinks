do $roles$
begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
end
$roles$;
create schema if not exists auth;
create or replace function auth.uid() returns uuid language sql stable as
$uid$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $uid$;
create schema if not exists private;
create table public.marketplace_payout_beneficiaries(
 id uuid primary key,user_id uuid not null,channel text not null,account_holder text not null,
 masked_account_label text not null,status text not null,rejection_reason text,verified_at timestamptz,
 created_at timestamptz not null default now()
);
create table private.marketplace_payout_beneficiary_details(
 beneficiary_id uuid primary key,bank_name text not null,account_identifier_type text not null,
 account_identifier text not null,bic_swift text,bank_branch text
);
