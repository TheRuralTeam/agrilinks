-- Separate administrative P2P application approval from operator activation.
-- Approval never fabricates KYC verification or activates a payment operator.
BEGIN;

CREATE OR REPLACE FUNCTION public.admin_review_p2p_beneficiary_application_with_level(
  p_application_id uuid,
  p_decision text,
  p_verification_level smallint DEFAULT NULL,
  p_evidence_reference text DEFAULT NULL,
  p_reason text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_application public.p2p_beneficiary_applications%rowtype;
  v_beneficiary_id uuid;
  v_level smallint := coalesce(p_verification_level, 0);
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_root_admin(auth.uid())
    OR public.has_admin_permission(auth.uid(), 'manage_payments'::public.admin_permission)
  ) THEN
    RAISE EXCEPTION 'PAYMENT_ADMIN_REQUIRED' USING errcode = '42501';
  END IF;

  IF p_decision NOT IN ('approved', 'rejected', 'under_review', 'suspended') THEN
    RAISE EXCEPTION 'INVALID_DECISION' USING errcode = '22023';
  END IF;
  IF v_level NOT BETWEEN 0 AND 3 THEN
    RAISE EXCEPTION 'INVALID_P2P_OPERATIONAL_LEVEL' USING errcode = '22023';
  END IF;
  IF p_evidence_reference IS NOT NULL
    AND length(btrim(p_evidence_reference)) > 255 THEN
    RAISE EXCEPTION 'P2P_REVIEW_EVIDENCE_REFERENCE_TOO_LONG' USING errcode = '22023';
  END IF;

  SELECT * INTO v_application
  FROM public.p2p_beneficiary_applications AS application
  WHERE application.id = p_application_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'APPLICATION_NOT_FOUND' USING errcode = 'P0002';
  END IF;
  IF v_application.user_id = auth.uid() THEN
    RAISE EXCEPTION 'CANNOT_REVIEW_OWN_P2P_BENEFICIARY' USING errcode = '42501';
  END IF;

  IF p_decision = 'approved' THEN
    IF NOT public.is_p2p_beneficiary_onboarding_enabled() THEN
      RAISE EXCEPTION 'P2P_COMPLIANCE_POLICY_NOT_ENABLED';
    END IF;

    -- This UPDATE is an administrative candidacy decision only. The consent
    -- trigger remains authoritative and requires the candidate's own consent.
    UPDATE public.p2p_beneficiary_applications
    SET status = 'approved',
        reviewed_by = auth.uid(),
        reviewed_at = now(),
        rejection_reason = NULL,
        updated_at = now()
    WHERE id = p_application_id;

    INSERT INTO public.p2p_beneficiaries AS existing (
      user_id, application_id, status, verified_at, verified_by,
      approved_at, approved_by, verification_level,
      per_transaction_limit, daily_limit, monthly_limit,
      simultaneous_limit, availability_status
    ) VALUES (
      v_application.user_id, v_application.id, 'pending', NULL, NULL,
      now(), auth.uid(), v_level,
      CASE v_level WHEN 1 THEN 1000000 WHEN 2 THEN 5000000 WHEN 3 THEN 60000000000 ELSE 0 END,
      CASE v_level WHEN 1 THEN 10000000 WHEN 2 THEN 100000000 WHEN 3 THEN 90000000000 ELSE 0 END,
      0, 3, 'offline'
    )
    ON CONFLICT (user_id) DO UPDATE
      SET application_id = EXCLUDED.application_id,
          status = CASE
            WHEN existing.status IN ('active', 'suspended', 'revoked')
              THEN public.p2p_beneficiaries.status
            ELSE 'pending'
          END,
          approved_at = coalesce(public.p2p_beneficiaries.approved_at, now()),
          approved_by = coalesce(existing.approved_by, auth.uid()),
          verified_at = CASE WHEN existing.status = 'active' THEN existing.verified_at ELSE NULL END,
          verified_by = CASE WHEN existing.status = 'active' THEN existing.verified_by ELSE NULL END,
          verification_level = EXCLUDED.verification_level,
          per_transaction_limit = EXCLUDED.per_transaction_limit,
          daily_limit = EXCLUDED.daily_limit,
          monthly_limit = EXCLUDED.monthly_limit,
          simultaneous_limit = EXCLUDED.simultaneous_limit,
          availability_status = CASE
            WHEN existing.status = 'active'
              THEN existing.availability_status
            ELSE 'offline'
          END,
          updated_at = now()
    RETURNING id INTO v_beneficiary_id;

    INSERT INTO public.p2p_limits (
      beneficiary_id, per_transaction, daily, monthly, simultaneous, updated_by
    ) VALUES (
      v_beneficiary_id,
      CASE v_level WHEN 1 THEN 1000000 WHEN 2 THEN 5000000 WHEN 3 THEN 60000000000 ELSE 0 END,
      CASE v_level WHEN 1 THEN 10000000 WHEN 2 THEN 100000000 WHEN 3 THEN 90000000000 ELSE 0 END,
      0, 3, auth.uid()
    )
    ON CONFLICT (beneficiary_id) DO UPDATE
      SET per_transaction = EXCLUDED.per_transaction,
          daily = EXCLUDED.daily,
          monthly = EXCLUDED.monthly,
          simultaneous = EXCLUDED.simultaneous,
          updated_by = auth.uid(),
          updated_at = now();

    INSERT INTO public.p2p_reputation (beneficiary_id)
    VALUES (v_beneficiary_id)
    ON CONFLICT (beneficiary_id) DO NOTHING;

    INSERT INTO public.p2p_audit_logs (beneficiary_id, actor_id, action, metadata)
    VALUES (
      v_beneficiary_id, auth.uid(), 'beneficiary.application.reviewed',
      jsonb_build_object(
        'application_id', p_application_id,
        'decision', p_decision,
        'operational_level_proposed', v_level,
        'review_evidence_reference', nullif(btrim(p_evidence_reference), ''),
        'operator_activated', false,
        'kyc_verified', false,
        'activation_blocker', 'LATEST_VERIFIED_KYC_AND_VERIFIED_BANK_ACCOUNT_REQUIRED'
      )
    );
  ELSE
    UPDATE public.p2p_beneficiary_applications
    SET status = p_decision,
        reviewed_by = auth.uid(),
        reviewed_at = now(),
        rejection_reason = CASE WHEN p_decision = 'rejected' THEN nullif(btrim(p_reason), '') ELSE NULL END,
        updated_at = now()
    WHERE id = p_application_id;

    SELECT id INTO v_beneficiary_id
    FROM public.p2p_beneficiaries
    WHERE user_id = v_application.user_id;

    IF v_beneficiary_id IS NOT NULL AND p_decision = 'suspended' THEN
      UPDATE public.p2p_beneficiaries
      SET status = 'suspended', availability_status = 'offline', updated_at = now()
      WHERE id = v_beneficiary_id;
    END IF;

    INSERT INTO public.p2p_audit_logs (beneficiary_id, actor_id, action, metadata)
    VALUES (
      v_beneficiary_id, auth.uid(), 'beneficiary.application.reviewed',
      jsonb_build_object('application_id', p_application_id, 'decision', p_decision, 'reason', p_reason)
    );
  END IF;

  RETURN v_beneficiary_id;
END;
$function$;

-- Activation/reinstatement is a separate privileged operation. A historic
-- verified_at value is not accepted as a substitute for the latest KYC case.
CREATE OR REPLACE FUNCTION public.admin_set_p2p_beneficiary_control(
  p_beneficiary_id uuid,
  p_action text,
  p_reason text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_beneficiary public.p2p_beneficiaries%rowtype;
  v_status text;
  v_audit_action text;
  v_reason text;
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_root_admin(auth.uid())
    OR public.has_admin_permission(auth.uid(), 'manage_payments'::public.admin_permission)
  ) THEN
    RAISE EXCEPTION 'PAYMENT_ADMIN_REQUIRED' USING errcode = '42501';
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('suspend', 'ban', 'reinstate') THEN
    RAISE EXCEPTION 'INVALID_BENEFICIARY_CONTROL_ACTION' USING errcode = '22023';
  END IF;
  v_reason := nullif(btrim(p_reason), '');
  IF v_reason IS NULL OR length(v_reason) < 4 OR length(v_reason) > 500 THEN
    RAISE EXCEPTION 'CONTROL_REASON_REQUIRED' USING errcode = '22023';
  END IF;

  SELECT * INTO v_beneficiary
  FROM public.p2p_beneficiaries
  WHERE id = p_beneficiary_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'P2P_BENEFICIARY_NOT_FOUND' USING errcode = 'P0002';
  END IF;
  IF v_beneficiary.user_id = auth.uid() THEN
    RAISE EXCEPTION 'CANNOT_REVIEW_OWN_P2P_BENEFICIARY' USING errcode = '42501';
  END IF;

  IF p_action = 'reinstate' THEN
    PERFORM private.lock_identity_verification_user(v_beneficiary.user_id);
    IF v_beneficiary.approved_at IS NULL THEN
      RAISE EXCEPTION 'P2P_APPLICATION_APPROVAL_REQUIRED' USING errcode = '23514';
    END IF;
    IF private.latest_identity_verification_status(v_beneficiary.user_id) IS DISTINCT FROM 'verified' THEN
      RAISE EXCEPTION 'LATEST_VERIFIED_KYC_REQUIRED_FOR_P2P_OPERATOR' USING errcode = '23514';
    END IF;
    IF NOT EXISTS (
      SELECT 1
      FROM public.p2p_beneficiary_accounts account
      WHERE account.beneficiary_id = v_beneficiary.id
        AND account.active IS TRUE
        AND account.verified_at IS NOT NULL
    ) THEN
      RAISE EXCEPTION 'VERIFIED_BANK_ACCOUNT_REQUIRED_FOR_P2P_ACTIVATION' USING errcode = '23514';
    END IF;
    v_status := 'active';
    v_audit_action := 'reinstated';
  ELSIF p_action = 'ban' THEN
    v_status := 'banned';
    v_audit_action := 'banned';
  ELSE
    v_status := 'suspended';
    v_audit_action := 'suspended';
  END IF;

  INSERT INTO public.p2p_beneficiary_controls (
    beneficiary_id, status, reason, updated_by, updated_at
  ) VALUES (
    v_beneficiary.id, v_status, v_reason, auth.uid(), now()
  )
  ON CONFLICT (beneficiary_id) DO UPDATE
    SET status = EXCLUDED.status,
        reason = EXCLUDED.reason,
        updated_by = EXCLUDED.updated_by,
        updated_at = EXCLUDED.updated_at;

  UPDATE public.p2p_beneficiaries
  SET status = CASE WHEN v_status = 'active' THEN 'active' ELSE 'suspended' END,
      availability_status = 'offline',
      updated_at = now()
  WHERE id = v_beneficiary.id;

  IF v_beneficiary.application_id IS NOT NULL THEN
    UPDATE public.p2p_beneficiary_applications
    SET status = CASE WHEN v_status = 'active' THEN 'approved' ELSE 'suspended' END,
        reviewed_by = auth.uid(),
        reviewed_at = now(),
        rejection_reason = NULL,
        updated_at = now()
    WHERE id = v_beneficiary.application_id;
  END IF;

  INSERT INTO public.p2p_beneficiary_control_events (
    beneficiary_id, application_id, actor_id, action, reason
  ) VALUES (
    v_beneficiary.id, v_beneficiary.application_id, auth.uid(), v_audit_action, v_reason
  );
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_review_p2p_beneficiary_application_with_level(uuid, text, smallint, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_p2p_beneficiary_application_with_level(uuid, text, smallint, text, text)
  TO authenticated;
REVOKE ALL ON FUNCTION public.admin_set_p2p_beneficiary_control(uuid, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_p2p_beneficiary_control(uuid, text, text)
  TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
