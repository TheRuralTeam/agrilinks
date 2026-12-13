-- Ensure beneficiary activation always depends on the latest KYC case.
-- Forward-only correction: preserve the complete KYC case history.
create or replace function private.latest_identity_verification_status(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select c.status
  from private.identity_verification_cases c
  where c.user_id = p_user_id
  order by c.created_at desc, c.id desc
  limit 1;
$$;

revoke all on function private.latest_identity_verification_status(uuid)
  from public, anon, authenticated, service_role;

create or replace function private.guard_payout_beneficiary_kyc()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'verified'
     and (tg_op = 'INSERT' or old.status is distinct from 'verified')
     and private.latest_identity_verification_status(new.user_id) is distinct from 'verified'
  then
    raise exception 'LATEST_VERIFIED_KYC_REQUIRED_BEFORE_PAYOUT_BENEFICIARY_APPROVAL'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

revoke all on function private.guard_payout_beneficiary_kyc()
  from public, anon, authenticated, service_role;

drop trigger if exists trg_guard_payout_beneficiary_kyc
  on public.marketplace_payout_beneficiaries;
create trigger trg_guard_payout_beneficiary_kyc
before insert or update of status
on public.marketplace_payout_beneficiaries
for each row execute function private.guard_payout_beneficiary_kyc();

create or replace function private.guard_p2p_beneficiary_kyc()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'active'
     and (tg_op = 'INSERT' or old.status is distinct from 'active')
     and private.latest_identity_verification_status(new.user_id) is distinct from 'verified'
  then
    raise exception 'LATEST_VERIFIED_KYC_REQUIRED_FOR_P2P_OPERATOR'
      using errcode = '23514';
  end if;

  if new.availability_status = 'online'
     and not exists (
       select 1
       from public.p2p_beneficiary_accounts a
       where a.beneficiary_id = new.id
         and a.active is true
         and a.verified_at is not null
     )
  then
    raise exception 'VERIFIED_BANK_ACCOUNT_REQUIRED_FOR_P2P_AVAILABILITY'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

revoke all on function private.guard_p2p_beneficiary_kyc()
  from public, anon, authenticated, service_role;

drop trigger if exists trg_guard_p2p_beneficiary_kyc
  on public.p2p_beneficiaries;
create trigger trg_guard_p2p_beneficiary_kyc
before insert or update of status, availability_status
on public.p2p_beneficiaries
for each row execute function private.guard_p2p_beneficiary_kyc();

comment on function private.latest_identity_verification_status(uuid) is
  'Returns the latest KYC case status for a user, deterministically ordered by created_at and id.';

