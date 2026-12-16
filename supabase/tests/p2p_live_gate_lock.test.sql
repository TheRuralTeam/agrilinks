DO $test$
DECLARE
  v_gate_constraint boolean;
  v_enable_guard boolean;
  v_legacy_approval_revoked boolean;
  v_legacy_account_add_revoked boolean;
  v_secure_approval_granted boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.p2p_manual_bank_configuration'::regclass
      AND conname = 'p2p_manual_bank_live_gate_requires_onboarding'
      AND pg_get_constraintdef(oid) ILIKE '%onboarding_enabled IS TRUE%'
  ) INTO v_gate_constraint;

  IF NOT v_gate_constraint THEN
    RAISE EXCEPTION 'Live P2P must require beneficiary onboarding to remain enabled';
  END IF;

  SELECT
    position('P2P_ONBOARDING_GATE_REQUIRED' IN function_definition) > 0
    AND position('COMPLIANCE_POLICY_REFERENCE_REQUIRED' IN function_definition) > 0
  INTO v_enable_guard
  FROM (
    SELECT pg_get_functiondef(
      'public.admin_configure_p2p_manual_bank(boolean,text)'::regprocedure
    ) AS function_definition
  ) AS admin_rpc;

  IF NOT v_enable_guard THEN
    RAISE EXCEPTION 'Admin RPC must enforce onboarding and compliance reference before enabling manual P2P';
  END IF;

  IF public.is_p2p_beneficiary_onboarding_enabled() IS DISTINCT FROM true
    OR public.is_p2p_manual_bank_enabled() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'P2P onboarding and manual method must be enabled in the configured test state';
  END IF;

  IF NOT has_function_privilege('authenticated', 'public.create_p2p_order(uuid,text)', 'EXECUTE')
    OR has_function_privilege('anon', 'public.create_p2p_order(uuid,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'P2P order creation must be authenticated-only';
  END IF;

  IF position(
    'P2P_MATCHING_BENEFICIARY_REQUIRED'
    IN pg_get_functiondef('public.create_p2p_order(uuid,text)'::regprocedure)
  ) = 0 THEN
    RAISE EXCEPTION 'P2P order creation must fail closed without a verified matching beneficiary';
  END IF;

  SELECT NOT has_function_privilege(
    'authenticated',
    'public.admin_review_p2p_beneficiary_application(uuid,text,text,numeric,numeric,numeric,integer)',
    'EXECUTE'
  ) INTO v_legacy_approval_revoked;

  IF NOT v_legacy_approval_revoked THEN
    RAISE EXCEPTION 'Legacy beneficiary approval RPC must not bypass the KYC and manage_payments review wrapper';
  END IF;

  SELECT NOT has_function_privilege(
    'authenticated',
    'public.admin_add_p2p_beneficiary_account(uuid,text,text,text,text,numeric)',
    'EXECUTE'
  ) INTO v_legacy_account_add_revoked;

  IF NOT v_legacy_account_add_revoked THEN
    RAISE EXCEPTION 'Legacy beneficiary account creation must not bypass independent account verification';
  END IF;

  SELECT has_function_privilege(
    'authenticated',
    'public.admin_review_p2p_beneficiary_application_with_level(uuid,text,smallint,text,text)',
    'EXECUTE'
  ) INTO v_secure_approval_granted;

  IF NOT v_secure_approval_granted THEN
    RAISE EXCEPTION 'The secure beneficiary review RPC must remain available to authenticated callers and enforce manage_payments internally';
  END IF;
  -- Approval is a candidacy decision, never operator activation or KYC evidence.
  IF position(
    'public.admin_review_p2p_beneficiary_application('
    IN pg_get_functiondef('public.admin_review_p2p_beneficiary_application_with_level(uuid,text,smallint,text,text)'::regprocedure)
  ) > 0 THEN
    RAISE EXCEPTION 'P2P application approval must not delegate to the legacy activation RPC';
  END IF;

  IF position(
    'LATEST_VERIFIED_KYC_REQUIRED_FOR_P2P_OPERATOR'
    IN pg_get_functiondef('public.admin_set_p2p_beneficiary_control(uuid,text,text)'::regprocedure)
  ) = 0 OR position(
    'VERIFIED_BANK_ACCOUNT_REQUIRED_FOR_P2P_ACTIVATION'
    IN pg_get_functiondef('public.admin_set_p2p_beneficiary_control(uuid,text,text)'::regprocedure)
  ) = 0 THEN
    RAISE EXCEPTION 'P2P activation must require latest verified KYC and an independently verified bank account';
  END IF;

  IF position(
    'operator_activated'
    IN pg_get_functiondef('public.admin_review_p2p_beneficiary_application_with_level(uuid,text,smallint,text,text)'::regprocedure)
  ) = 0 OR position(
    '''pending'''
    IN pg_get_functiondef('public.admin_review_p2p_beneficiary_application_with_level(uuid,text,smallint,text,text)'::regprocedure)
  ) = 0 THEN
    RAISE EXCEPTION 'P2P application approval must leave the operator pending';
  END IF;

END;
$test$;
