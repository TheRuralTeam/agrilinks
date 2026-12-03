DO $test$
DECLARE
  v_application_fields boolean;
  v_nomination_guards boolean;
  v_user_consent_flow boolean;
  v_user_consent_trigger_guard boolean;
  v_approval_requires_consent boolean;
BEGIN
  SELECT
    EXISTS (
      SELECT 1 FROM pg_attribute
      WHERE attrelid = 'public.p2p_beneficiary_applications'::regclass
        AND attname = 'invited_by'
        AND NOT attisdropped
    )
    AND EXISTS (
      SELECT 1 FROM pg_attribute
      WHERE attrelid = 'public.p2p_beneficiary_applications'::regclass
        AND attname = 'user_consent_at'
        AND NOT attisdropped
    )
  INTO v_application_fields;
  IF NOT v_application_fields THEN
    RAISE EXCEPTION 'P2P nominations must persist inviter and applicant consent';
  END IF;

  SELECT position(
    'USER_ADMIN_REQUIRED'
    IN pg_get_functiondef('public.admin_create_p2p_beneficiary_application(uuid)'::regprocedure)
  ) > 0
  AND position(
    'P2P_BENEFICIARY_ALREADY_EXISTS'
    IN pg_get_functiondef('public.admin_create_p2p_beneficiary_application(uuid)'::regprocedure)
  ) > 0
  AND position(
    'INSERT INTO PUBLIC.P2P_BENEFICIARIES'
    IN upper(pg_get_functiondef('public.admin_create_p2p_beneficiary_application(uuid)'::regprocedure))
  ) = 0
  AND NOT has_function_privilege(
    'anon',
    'public.admin_create_p2p_beneficiary_application(uuid)',
    'EXECUTE'
  )
  AND has_function_privilege(
    'authenticated',
    'public.admin_create_p2p_beneficiary_application(uuid)',
    'EXECUTE'
  )
  INTO v_nomination_guards;
  IF NOT v_nomination_guards THEN
    RAISE EXCEPTION 'Admin nomination must be restricted and must not activate a beneficiary';
  END IF;

  SELECT position(
    'user_consent_at = now()'
    IN pg_get_functiondef('public.submit_p2p_beneficiary_application(text,text,text[],text)'::regprocedure)
  ) > 0
  AND position(
    'v_application.invited_by is null'
    IN pg_get_functiondef('public.submit_p2p_beneficiary_application(text,text,text[],text)'::regprocedure)
  ) > 0
  INTO v_user_consent_flow;
  IF NOT v_user_consent_flow THEN
    RAISE EXCEPTION 'The user must confirm and submit the invited P2P application themselves';
  END IF;

  SELECT position(
    'P2P_APPLICATION_CONSENT_MUST_BE_RECORDED_BY_USER'
    IN pg_get_functiondef('public.enforce_p2p_application_compliance_gate()'::regprocedure)
  ) > 0
  AND position(
    'new.user_id is distinct from auth.uid()'
    IN pg_get_functiondef('public.enforce_p2p_application_compliance_gate()'::regprocedure)
  ) > 0
  AND position(
    'new.invited_by is null'
    IN pg_get_functiondef('public.enforce_p2p_application_compliance_gate()'::regprocedure)
  ) > 0
  INTO v_user_consent_trigger_guard;
  IF NOT v_user_consent_trigger_guard THEN
    RAISE EXCEPTION 'Existing or invited applications must not receive inferred consent';
  END IF;

  SELECT position(
    'P2P_APPLICATION_USER_CONSENT_REQUIRED'
    IN pg_get_functiondef('public.enforce_p2p_application_consent_before_approval()'::regprocedure)
  ) > 0
  INTO v_approval_requires_consent;
  IF NOT v_approval_requires_consent THEN
    RAISE EXCEPTION 'P2P beneficiary approval must require recorded user consent';
  END IF;
END;
$test$;
