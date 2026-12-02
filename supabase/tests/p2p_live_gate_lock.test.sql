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
      AND conname = 'p2p_manual_bank_live_gate_closed_check'
      AND pg_get_constraintdef(oid) ILIKE '%enabled IS FALSE%'
  ) INTO v_gate_constraint;

  IF NOT v_gate_constraint THEN
    RAISE EXCEPTION 'Manual P2P gate must remain disabled until a custody provider is integrated';
  END IF;

  SELECT position(
    'P2P_LIVE_GATE_LOCKED_CUSTODY_PROVIDER_REQUIRED'
    IN pg_get_functiondef(
      'public.admin_configure_p2p_manual_bank(boolean,text)'::regprocedure
    )
  ) > 0 INTO v_enable_guard;

  IF NOT v_enable_guard THEN
    RAISE EXCEPTION 'Admin RPC must reject attempts to enable the manual P2P live gate';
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
END;
$test$;
