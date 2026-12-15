-- Revoke beneficiary eligibility when the latest KYC case becomes non-verified.
-- Serialize KYC changes and beneficiary activation per user to avoid stale reads.
create or replace function private.lock_identity_verification_user(p_user_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if p_user_id is null then
    raise exception 'KYC_USER_REQUIRED' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(
    hashtextextended('identity-verification:' || p_user_id::text, 0)
  );
end;
$$;

revoke all on function private.lock_identity_verification_user(uuid)
  from public, anon, authenticated, service_role;

create or replace function private.lock_identity_verification_case_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and old.user_id is distinct from new.user_id then
    raise exception 'KYC_CASE_USER_IMMUTABLE' using errcode = '23514';
  end if;
  perform private.lock_identity_verification_user(new.user_id);
  return new;
end;
$$;

revoke all on function private.lock_identity_verification_case_user()
  from public, anon, authenticated, service_role;

drop trigger if exists trg_lock_identity_verification_case_user
  on private.identity_verification_cases;
create trigger trg_lock_identity_verification_case_user
before insert or update of status, user_id
on private.identity_verification_cases
for each row execute function private.lock_identity_verification_case_user();

create or replace function private.guard_payout_beneficiary_kyc()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.lock_identity_verification_user(new.user_id);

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

create or replace function private.guard_p2p_beneficiary_kyc()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.lock_identity_verification_user(new.user_id);

  if new.status = 'active'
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

create or replace function private.revoke_beneficiary_eligibility_on_kyc_regression()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_latest_status text;
begin
  v_latest_status := private.latest_identity_verification_status(new.user_id);

  if v_latest_status is distinct from 'verified' then
    with payout_revocations as (
      update public.marketplace_payout_beneficiaries
      set status = 'rejected',
          verified_at = null,
          verified_by = null,
          rejection_reason = 'KYC_REVALIDATION_REQUIRED',
          updated_at = now()
      where user_id = new.user_id
        and status = 'verified'
      returning id
    ),
    p2p_revocations as (
      update public.p2p_beneficiaries
      set status = case when status = 'active' then 'suspended' else status end,
          availability_status = 'offline',
          updated_at = now()
      where user_id = new.user_id
        and (status = 'active' or availability_status <> 'offline')
      returning id
    ),
    blocked_payouts as (
      update public.marketplace_payouts p
      set status = 'blocked',
          failure_reason = 'KYC_REVALIDATION_REQUIRED',
          updated_at = now()
      where p.beneficiary_id in (select id from payout_revocations)
        and p.status in ('awaiting_manual_payout', 'failed')
      returning p.id
    )
    insert into private.identity_verification_events(
      case_id, actor_user_id, event_type, event_metadata
    )
    select
      new.id,
      auth.uid(),
      'beneficiary.eligibility_revoked',
      jsonb_build_object(
        'latest_kyc_status', v_latest_status,
        'payout_beneficiary_ids',
          coalesce((select jsonb_agg(id) from payout_revocations), '[]'::jsonb),
        'p2p_beneficiary_ids',
          coalesce((select jsonb_agg(id) from p2p_revocations), '[]'::jsonb),
        'blocked_payout_ids',
          coalesce((select jsonb_agg(id) from blocked_payouts), '[]'::jsonb),
        'processing_payout_ids',
          coalesce((
            select jsonb_agg(p.id)
            from public.marketplace_payouts p
            where p.beneficiary_id in (select id from payout_revocations)
              and p.status = 'processing'
          ), '[]'::jsonb)
      )
    where exists (select 1 from payout_revocations)
       or exists (select 1 from p2p_revocations);
  end if;

  return new;
end;
$$;

revoke all on function private.revoke_beneficiary_eligibility_on_kyc_regression()
  from public, anon, authenticated, service_role;

drop trigger if exists trg_revoke_beneficiary_eligibility_on_kyc_regression
  on private.identity_verification_cases;
create trigger trg_revoke_beneficiary_eligibility_on_kyc_regression
after insert or update of status
on private.identity_verification_cases
for each row execute function private.revoke_beneficiary_eligibility_on_kyc_regression();

comment on function private.revoke_beneficiary_eligibility_on_kyc_regression() is
  'Revokes payout/P2P beneficiary eligibility when the latest KYC case is not verified; leaves already-processing payouts untouched and records an immutable KYC event.';
