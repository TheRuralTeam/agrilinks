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
create schema if not exists private;
create table public.users(id uuid primary key,user_type text);
create table public.marketplace_payout_beneficiaries(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null,channel text not null,provider_beneficiary_ref text not null,
 account_holder text not null,masked_account_label text not null,currency text not null,
 status text not null,verified_at timestamptz,verified_by uuid,rejection_reason text,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create table private.marketplace_payout_beneficiary_details(
 beneficiary_id uuid primary key,bank_name text not null,account_identifier_type text not null,
 account_identifier text not null,bic_swift text,bank_branch text,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
alter table private.marketplace_payout_beneficiary_details enable row level security;
create table public.marketplace_payout_audit(
 id uuid primary key default gen_random_uuid(),beneficiary_id uuid not null,actor_id uuid not null,
 action text not null,metadata jsonb not null default '{}',created_at timestamptz not null default now()
);
create or replace function private.is_valid_iban(p_iban text) returns boolean
language sql immutable strict as $iban$ select false $iban$;

create or replace function public.submit_my_marketplace_payout_bank_details(
  p_bank_name text,
  p_account_holder text,
  p_account_identifier_type text,
  p_account_identifier text,
  p_bic_swift text default null,
  p_bank_branch text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $submit$
declare
  v_actor_id uuid := auth.uid();
  v_user public.users%rowtype;
  v_beneficiary_id uuid;
  v_identifier text;
  v_masked text;
  v_reference text;
begin
  if v_actor_id is null then
    raise exception 'AUTH_REQUIRED' using errcode = '42501';
  end if;

  select * into v_user
  from public.users
  where id = v_actor_id
  for update;
  if not found then
    raise exception 'PROFILE_NOT_FOUND' using errcode = 'P0002';
  end if;

  if v_user.user_type is null or v_user.user_type::text not in ('agricultor','motorista') then
    raise exception 'PAYOUT_BANK_DETAILS_ONLY_FOR_SUPPLIERS_AND_DRIVERS' using errcode = '42501';
  end if;

  if nullif(btrim(p_bank_name), '') is null
     or char_length(btrim(p_bank_name)) > 100
     or nullif(btrim(p_account_holder), '') is null
     or char_length(btrim(p_account_holder)) not between 2 and 160
     or p_account_identifier_type is null
     or p_account_identifier_type not in ('iban','nib','account_number')
     or nullif(btrim(p_account_identifier), '') is null
     or (p_bic_swift is not null and upper(btrim(p_bic_swift)) !~ '^[A-Z0-9]{8}([A-Z0-9]{3})?$') then
    raise exception 'INVALID_PAYOUT_BANK_DETAILS' using errcode = '22023';
  end if;

  v_identifier := upper(regexp_replace(btrim(p_account_identifier), '[[:space:]-]', '', 'g'));
  if p_account_identifier_type = 'iban' and not private.is_valid_iban(v_identifier) then
    raise exception 'INVALID_IBAN_CHECKSUM_OR_FORMAT' using errcode = '22023';
  elsif p_account_identifier_type = 'nib' and v_identifier !~ '^[0-9]{21}$' then
    raise exception 'INVALID_ANGOLA_NIB_FORMAT' using errcode = '22023';
  elsif p_account_identifier_type = 'account_number' and v_identifier !~ '^[A-Z0-9]{5,34}$' then
    raise exception 'INVALID_BANK_ACCOUNT_NUMBER_FORMAT' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.marketplace_payout_beneficiaries b
    where b.user_id = v_actor_id and b.status = 'verified'
  ) then
    raise exception 'EXISTING_VERIFIED_OR_DISABLED_PAYOUT_DESTINATION_REQUIRES_ADMIN_REVIEW'
      using errcode = '23514';
  end if;

  select b.id into v_beneficiary_id
  from public.marketplace_payout_beneficiaries b
  where b.user_id = v_actor_id
    and b.channel = 'bank_transfer'
    and b.status in ('pending','rejected')
  order by b.created_at desc
  limit 1
  for update;

  v_masked := case p_account_identifier_type
    when 'iban' then 'IBAN •••• ' || right(v_identifier, 4)
    when 'nib' then 'NIB •••• ' || right(v_identifier, 4)
    else 'Conta •••• ' || right(v_identifier, 4)
  end;
  v_reference := 'manual-bank:' || gen_random_uuid()::text;

  if v_beneficiary_id is null then
    insert into public.marketplace_payout_beneficiaries(
      user_id, channel, provider_beneficiary_ref, account_holder,
      masked_account_label, currency, status
    )
    values (
      v_actor_id, 'bank_transfer', v_reference, btrim(p_account_holder),
      v_masked, 'AOA', 'pending'
    )
    returning id into v_beneficiary_id;
  else
    update public.marketplace_payout_beneficiaries
    set provider_beneficiary_ref = v_reference,
        account_holder = btrim(p_account_holder),
        masked_account_label = v_masked,
        status = 'pending',
        verified_at = null,
        verified_by = null,
        rejection_reason = null,
        updated_at = now()
    where id = v_beneficiary_id;
  end if;

  insert into private.marketplace_payout_beneficiary_details(
    beneficiary_id, bank_name, account_identifier_type, account_identifier,
    bic_swift, bank_branch, updated_at
  )
  values (
    v_beneficiary_id, btrim(p_bank_name), p_account_identifier_type, v_identifier,
    nullif(upper(btrim(p_bic_swift)), ''), nullif(btrim(p_bank_branch), ''), now()
  )
  on conflict (beneficiary_id) do update
    set bank_name = excluded.bank_name,
        account_identifier_type = excluded.account_identifier_type,
        account_identifier = excluded.account_identifier,
        bic_swift = excluded.bic_swift,
        bank_branch = excluded.bank_branch,
        updated_at = now();

  insert into public.marketplace_payout_audit(beneficiary_id, actor_id, action, metadata)
  values (
    v_beneficiary_id, v_actor_id, 'beneficiary.submitted_by_owner',
    jsonb_build_object(
      'channel', 'bank_transfer',
      'account_identifier_type', p_account_identifier_type,
      'bank_name', btrim(p_bank_name),
      'masked_account_label', v_masked
    )
  );

  return v_beneficiary_id;
end;
$submit$;

revoke all on function public.submit_my_marketplace_payout_bank_details(text,text,text,text,text,text) from public, anon;
grant execute on function public.submit_my_marketplace_payout_bank_details(text,text,text,text,text,text) to authenticated;


