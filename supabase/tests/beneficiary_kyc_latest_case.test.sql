-- Regression coverage for latest-case KYC enforcement on payout and P2P beneficiaries.
do $test$
declare
  v_user_old_verified uuid := '10000000-0000-0000-0000-000000000001';
  v_user_latest_verified uuid := '10000000-0000-0000-0000-000000000002';
  v_user_review_required uuid := '10000000-0000-0000-0000-000000000003';
  v_user_expired uuid := '10000000-0000-0000-0000-000000000004';
  v_user_pending uuid := '10000000-0000-0000-0000-000000000005';
  v_user_no_case uuid := '10000000-0000-0000-0000-000000000006';
  v_payout_id uuid;
  v_p2p_id uuid;
begin
  -- Historical verified must not override a newer rejection.
  insert into private.identity_verification_cases(user_id,status,created_at)
  values
    (v_user_old_verified,'verified','2026-12-01 10:00:00+00'),
    (v_user_old_verified,'rejected','2026-12-02 10:00:00+00');

  if private.latest_identity_verification_status(v_user_old_verified) is distinct from 'rejected' then
    raise exception 'latest KYC status did not select the newer rejection';
  end if;

  insert into public.marketplace_payout_beneficiaries(user_id,status)
  values(v_user_old_verified,'pending')
  returning id into v_payout_id;

  begin
    update public.marketplace_payout_beneficiaries
    set status='verified' where id=v_payout_id;
    raise exception 'TEST_EXPECTED_PAYOUT_KYC_REJECTION';
  exception when check_violation then
    if sqlerrm not like 'LATEST_VERIFIED_KYC_REQUIRED_BEFORE_PAYOUT_BENEFICIARY_APPROVAL%' then
      raise;
    end if;
  end;

  -- INSERT must be guarded too; the previous trigger only covered UPDATE.
  begin
    insert into public.marketplace_payout_beneficiaries(user_id,status)
    values(v_user_old_verified,'verified');
    raise exception 'TEST_EXPECTED_PAYOUT_INSERT_KYC_REJECTION';
  exception when check_violation then
    if sqlerrm not like 'LATEST_VERIFIED_KYC_REQUIRED_BEFORE_PAYOUT_BENEFICIARY_APPROVAL%' then
      raise;
    end if;
  end;

  begin
    insert into public.p2p_beneficiaries(user_id,status,availability_status)
    values(v_user_old_verified,'active','offline');
    raise exception 'TEST_EXPECTED_P2P_KYC_REJECTION';
  exception when check_violation then
    if sqlerrm not like 'LATEST_VERIFIED_KYC_REQUIRED_FOR_P2P_OPERATOR%' then
      raise;
    end if;
  end;

  -- A newer review_required case must also invalidate the old verified case.
  insert into private.identity_verification_cases(user_id,status,created_at)
  values(v_user_review_required,'verified','2026-12-01 10:00:00+00'),
        (v_user_review_required,'review_required','2026-12-02 10:00:00+00');

  begin
    insert into public.p2p_beneficiaries(user_id,status,availability_status)
    values(v_user_review_required,'active','offline');
    raise exception 'TEST_EXPECTED_REVIEW_REQUIRED_REJECTION';
  exception when check_violation then
    if sqlerrm not like 'LATEST_VERIFIED_KYC_REQUIRED_FOR_P2P_OPERATOR%' then
      raise;
    end if;
  end;

  -- Expired and pending latest cases, and users without any KYC case, must fail closed.
  insert into private.identity_verification_cases(user_id,status,created_at)
  values
    (v_user_expired,'verified','2026-12-01 10:00:00+00'),
    (v_user_expired,'expired','2026-12-02 10:00:00+00'),
    (v_user_pending,'verified','2026-12-01 10:00:00+00'),
    (v_user_pending,'pending','2026-12-02 10:00:00+00');

  begin
    insert into public.p2p_beneficiaries(user_id,status,availability_status)
    values(v_user_expired,'active','offline');
    raise exception 'TEST_EXPECTED_EXPIRED_KYC_REJECTION';
  exception when check_violation then
    if sqlerrm not like 'LATEST_VERIFIED_KYC_REQUIRED_FOR_P2P_OPERATOR%' then
      raise;
    end if;
  end;

  begin
    insert into public.marketplace_payout_beneficiaries(user_id,status)
    values(v_user_pending,'verified');
    raise exception 'TEST_EXPECTED_PENDING_KYC_REJECTION';
  exception when check_violation then
    if sqlerrm not like 'LATEST_VERIFIED_KYC_REQUIRED_BEFORE_PAYOUT_BENEFICIARY_APPROVAL%' then
      raise;
    end if;
  end;

  begin
    insert into public.p2p_beneficiaries(user_id,status,availability_status)
    values(v_user_no_case,'active','offline');
    raise exception 'TEST_EXPECTED_MISSING_KYC_REJECTION';
  exception when check_violation then
    if sqlerrm not like 'LATEST_VERIFIED_KYC_REQUIRED_FOR_P2P_OPERATOR%' then
      raise;
    end if;
  end;

  -- Current latest verified case remains eligible.
  insert into private.identity_verification_cases(user_id,status,created_at)
  values(v_user_latest_verified,'rejected','2026-12-01 10:00:00+00'),
        (v_user_latest_verified,'verified','2026-12-02 10:00:00+00');

  if private.latest_identity_verification_status(v_user_latest_verified) is distinct from 'verified' then
    raise exception 'latest verified KYC case was not selected';
  end if;

  insert into public.marketplace_payout_beneficiaries(user_id,status)
  values(v_user_latest_verified,'verified');

  insert into public.p2p_beneficiaries(user_id,status,availability_status)
  values(v_user_latest_verified,'active','offline')
  returning id into v_p2p_id;

  -- Tie timestamps are deterministic: the higher UUID wins by explicit tiebreaker.
  insert into private.identity_verification_cases(id,user_id,status,created_at)
  values
    ('20000000-0000-0000-0000-000000000001',v_user_latest_verified,'verified','2026-12-03 10:00:00+00'),
    ('20000000-0000-0000-0000-000000000002',v_user_latest_verified,'rejected','2026-12-03 10:00:00+00');

  if private.latest_identity_verification_status(v_user_latest_verified) is distinct from 'rejected' then
    raise exception 'KYC latest-case tie-breaker is not deterministic';
  end if;

  begin
    update public.p2p_beneficiaries set status='pending' where id=v_p2p_id;
    update public.p2p_beneficiaries set status='active' where id=v_p2p_id;
    raise exception 'TEST_EXPECTED_TIED_LATEST_KYC_REJECTION';
  exception when check_violation then
    if sqlerrm not like 'LATEST_VERIFIED_KYC_REQUIRED_FOR_P2P_OPERATOR%' then
      raise;
    end if;
  end;

  if has_function_privilege('anon','private.latest_identity_verification_status(uuid)','EXECUTE')
     or has_function_privilege('authenticated','private.latest_identity_verification_status(uuid)','EXECUTE')
     or has_function_privilege('service_role','private.latest_identity_verification_status(uuid)','EXECUTE') then
    raise exception 'Private KYC helper must not be executable by API roles';
  end if;
end;
$test$;
