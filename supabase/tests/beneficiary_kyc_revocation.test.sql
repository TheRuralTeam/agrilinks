-- Verify automatic revocation when a newer KYC result is not verified.
do $test$
declare
  v_user uuid := '30000000-0000-0000-0000-000000000001';
  v_payout_beneficiary uuid;
  v_p2p_beneficiary uuid;
  v_waiting_payout uuid;
  v_processing_payout uuid;
begin
  insert into private.identity_verification_cases(user_id,status,created_at)
  values(v_user,'verified','2026-12-01 10:00:00+00');

  insert into public.marketplace_payout_beneficiaries(user_id,status)
  values(v_user,'verified')
  returning id into v_payout_beneficiary;

  insert into public.marketplace_payouts(beneficiary_id,status,failure_reason)
  values(v_payout_beneficiary,'awaiting_manual_payout',null)
  returning id into v_waiting_payout;

  insert into public.marketplace_payouts(beneficiary_id,status,failure_reason)
  values(v_payout_beneficiary,'processing',null)
  returning id into v_processing_payout;

  insert into public.p2p_beneficiaries(user_id,status,availability_status)
  values(v_user,'active','offline')
  returning id into v_p2p_beneficiary;

  insert into public.p2p_beneficiary_accounts(beneficiary_id,active,verified_at)
  values(v_p2p_beneficiary,true,now());

  update public.p2p_beneficiaries
  set availability_status='online'
  where id=v_p2p_beneficiary;

  -- A newer failed KYC case must revoke active beneficiary access.
  insert into private.identity_verification_cases(user_id,status,created_at)
  values(v_user,'rejected','2099-01-01 00:00:00+00');

  if (select status from public.marketplace_payout_beneficiaries where id=v_payout_beneficiary)
      is distinct from 'rejected' then
    raise exception 'PAYOUT_BENEFICIARY_NOT_REVOKED';
  end if;

  if exists (
    select 1 from public.marketplace_payout_beneficiaries
    where id=v_payout_beneficiary and (verified_at is not null or verified_by is not null)
  ) then
    raise exception 'PAYOUT_BENEFICIARY_VERIFICATION_NOT_CLEARED';
  end if;

  if not exists (
    select 1 from public.p2p_beneficiaries
    where id=v_p2p_beneficiary and status='suspended' and availability_status='offline'
  ) then
    raise exception 'P2P_BENEFICIARY_NOT_SUSPENDED_OFFLINE';
  end if;

  if not exists (
    select 1 from public.marketplace_payouts
    where id=v_waiting_payout and status='blocked'
      and failure_reason='KYC_REVALIDATION_REQUIRED'
  ) then
    raise exception 'AWAITING_PAYOUT_NOT_BLOCKED';
  end if;

  if not exists (
    select 1 from public.marketplace_payouts
    where id=v_processing_payout and status='processing'
  ) then
    raise exception 'PROCESSING_PAYOUT_MUST_NOT_BE_MUTATED_AUTOMATICALLY';
  end if;

  if not exists (
    select 1 from private.identity_verification_events
    where case_id in (
      select id from private.identity_verification_cases where user_id=v_user and status='rejected'
    )
    and event_type='beneficiary.eligibility_revoked'
    and event_metadata->'payout_beneficiary_ids' ? v_payout_beneficiary::text
    and event_metadata->'p2p_beneficiary_ids' ? v_p2p_beneficiary::text
    and event_metadata->'processing_payout_ids' ? v_processing_payout::text
  ) then
    raise exception 'KYC_REVOCATION_AUDIT_EVENT_MISSING';
  end if;

  -- A later successful KYC result does not silently reactivate either beneficiary.
  insert into private.identity_verification_cases(user_id,status,created_at)
  values(v_user,'verified','2100-01-01 00:00:00+00');

  if (select status from public.marketplace_payout_beneficiaries where id=v_payout_beneficiary)
      is distinct from 'rejected'
     or not exists (
       select 1 from public.p2p_beneficiaries
       where id=v_p2p_beneficiary and status='suspended' and availability_status='offline'
     ) then
    raise exception 'KYC_SUCCESS_MUST_NOT_AUTO_REACTIVATE_BENEFICIARIES';
  end if;

  -- Simulate a later manual re-approval after the new KYC case is verified.
  update public.marketplace_payout_beneficiaries
  set status='verified', verified_at=now(), verified_by='30000000-0000-0000-0000-000000000099'
  where id=v_payout_beneficiary;

  update public.p2p_beneficiaries
  set status='active', availability_status='online'
  where id=v_p2p_beneficiary;

  -- Provider callbacks may update an existing case; UPDATE must revoke as well as INSERT.
  update private.identity_verification_cases
  set status='review_required'
  where user_id=v_user and created_at='2100-01-01 00:00:00+00';

  if (select status from public.marketplace_payout_beneficiaries where id=v_payout_beneficiary)
      is distinct from 'rejected'
     or not exists (
       select 1 from public.p2p_beneficiaries
       where id=v_p2p_beneficiary and status='suspended' and availability_status='offline'
     ) then
    raise exception 'KYC_UPDATE_DID_NOT_REVOKE_BENEFICIARIES';
  end if;

  if not exists (
    select 1 from private.identity_verification_events
    where event_type='beneficiary.eligibility_revoked'
      and event_metadata->>'latest_kyc_status'='review_required'
      and event_metadata->'payout_beneficiary_ids' ? v_payout_beneficiary::text
      and event_metadata->'p2p_beneficiary_ids' ? v_p2p_beneficiary::text
  ) then
    raise exception 'KYC_UPDATE_REVOCATION_EVENT_MISSING';
  end if;
end;
$test$;
