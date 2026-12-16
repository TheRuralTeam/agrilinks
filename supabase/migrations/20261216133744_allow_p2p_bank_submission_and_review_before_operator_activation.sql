-- Restore the production forward migration that separates bank-account review
-- from operator activation. Keep account submission and independent review available
-- for an approved applicant whose beneficiary remains pending KYC.
BEGIN;

CREATE OR REPLACE FUNCTION public.submit_p2p_beneficiary_bank_account(
  p_account_identifier text,
  p_account_holder text,
  p_instructions text DEFAULT NULL,
  p_max_amount numeric DEFAULT 0
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_beneficiary public.p2p_beneficiaries%rowtype;
  v_legal_name text;
  v_account_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_p2p_beneficiary_onboarding_enabled() THEN
    RAISE EXCEPTION 'P2P_COMPLIANCE_POLICY_NOT_ENABLED' USING ERRCODE = '23514';
  END IF;

  IF nullif(btrim(p_account_identifier), '') IS NULL
    OR length(btrim(p_account_identifier)) > 100
    OR nullif(btrim(p_account_holder), '') IS NULL
    OR length(btrim(p_account_holder)) > 160 THEN
    RAISE EXCEPTION 'BANK_ACCOUNT_DATA_REQUIRED' USING ERRCODE = '22023';
  END IF;

  IF coalesce(p_max_amount, 0) < 0 OR coalesce(p_max_amount, 0) > 1000000000000 THEN
    RAISE EXCEPTION 'INVALID_MAX_AMOUNT' USING ERRCODE = '22023';
  END IF;

  IF p_instructions IS NOT NULL AND length(p_instructions) > 500 THEN
    RAISE EXCEPTION 'BANK_INSTRUCTIONS_TOO_LONG' USING ERRCODE = '22023';
  END IF;

  SELECT beneficiary.*
  INTO v_beneficiary
  FROM public.p2p_beneficiaries AS beneficiary
  WHERE beneficiary.user_id = auth.uid()
    AND beneficiary.status IN ('pending', 'active')
    AND beneficiary.approved_at IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.p2p_beneficiary_applications AS application
      WHERE application.id = beneficiary.application_id
        AND application.user_id = auth.uid()
        AND application.status = 'approved'
        AND application.user_consent_at IS NOT NULL
    )
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'P2P_APPLICATION_APPROVAL_REQUIRED' USING ERRCODE = '23514';
  END IF;

  SELECT application.legal_name
  INTO v_legal_name
  FROM public.p2p_beneficiary_applications AS application
  WHERE application.id = v_beneficiary.application_id
    AND application.user_id = auth.uid()
    AND application.status = 'approved'
    AND application.user_consent_at IS NOT NULL;

  IF v_legal_name IS NULL
    OR lower(btrim(v_legal_name)) <> lower(btrim(p_account_holder)) THEN
    RAISE EXCEPTION 'BANK_ACCOUNT_HOLDER_MUST_MATCH_VERIFIED_NAME' USING ERRCODE = '23514';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.p2p_beneficiary_accounts AS account
    WHERE account.beneficiary_id = v_beneficiary.id
      AND account.channel = 'bank_transfer'
      AND account.active IS FALSE
      AND account.verified_at IS NULL
  ) THEN
    RAISE EXCEPTION 'BANK_ACCOUNT_REVIEW_ALREADY_PENDING' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.p2p_beneficiary_accounts (
    beneficiary_id,
    channel,
    account_identifier,
    account_holder,
    currency,
    instructions,
    max_amount,
    active,
    verified_at,
    verified_by
  ) VALUES (
    v_beneficiary.id,
    'bank_transfer',
    btrim(p_account_identifier),
    btrim(p_account_holder),
    'AOA',
    nullif(btrim(p_instructions), ''),
    coalesce(p_max_amount, 0),
    false,
    NULL,
    NULL
  )
  RETURNING id INTO v_account_id;

  INSERT INTO public.p2p_audit_logs (beneficiary_id, actor_id, action, metadata)
  VALUES (
    v_beneficiary.id,
    auth.uid(),
    'beneficiary.bank_account.submitted',
    jsonb_build_object('account_id', v_account_id, 'currency', 'AOA')
  );

  RETURN v_account_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_verify_p2p_bank_account(
  p_account_id uuid,
  p_evidence_reference text,
  p_reviewer_note text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_account public.p2p_beneficiary_accounts%rowtype;
  v_beneficiary public.p2p_beneficiaries%rowtype;
  v_legal_name text;
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_root_admin(auth.uid())
    OR public.has_admin_permission(auth.uid(), 'manage_payments'::public.admin_permission)
  ) THEN
    RAISE EXCEPTION 'PAYMENT_ADMIN_REQUIRED' USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_p2p_beneficiary_onboarding_enabled() THEN
    RAISE EXCEPTION 'P2P_COMPLIANCE_POLICY_NOT_ENABLED' USING ERRCODE = '23514';
  END IF;

  IF nullif(btrim(p_evidence_reference), '') IS NULL
    OR length(btrim(p_evidence_reference)) > 255
    OR (p_reviewer_note IS NOT NULL AND length(p_reviewer_note) > 500) THEN
    RAISE EXCEPTION 'BANK_ACCOUNT_VERIFICATION_EVIDENCE_REQUIRED' USING ERRCODE = '22023';
  END IF;

  SELECT account.*
  INTO v_account
  FROM public.p2p_beneficiary_accounts AS account
  WHERE account.id = p_account_id
    AND account.channel = 'bank_transfer'
    AND account.currency = 'AOA'
    AND account.active IS FALSE
    AND account.verified_at IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PENDING_BANK_ACCOUNT_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  SELECT beneficiary.*
  INTO v_beneficiary
  FROM public.p2p_beneficiaries AS beneficiary
  WHERE beneficiary.id = v_account.beneficiary_id
    AND beneficiary.status IN ('pending', 'active')
    AND beneficiary.approved_at IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.p2p_beneficiary_applications AS application
      WHERE application.id = beneficiary.application_id
        AND application.user_id = beneficiary.user_id
        AND application.status = 'approved'
        AND application.user_consent_at IS NOT NULL
    )
  FOR UPDATE;

  IF NOT FOUND OR v_beneficiary.user_id = auth.uid() THEN
    RAISE EXCEPTION 'INDEPENDENT_BANK_ACCOUNT_REVIEW_REQUIRED' USING ERRCODE = '42501';
  END IF;

  SELECT application.legal_name
  INTO v_legal_name
  FROM public.p2p_beneficiary_applications AS application
  WHERE application.id = v_beneficiary.application_id
    AND application.user_id = v_beneficiary.user_id
    AND application.status = 'approved'
    AND application.user_consent_at IS NOT NULL;

  IF v_legal_name IS NULL
    OR lower(btrim(v_legal_name)) <> lower(btrim(v_account.account_holder)) THEN
    RAISE EXCEPTION 'BANK_ACCOUNT_HOLDER_MISMATCH' USING ERRCODE = '23514';
  END IF;

  UPDATE public.p2p_beneficiary_accounts AS account
  SET active = false, updated_at = now()
  WHERE account.beneficiary_id = v_beneficiary.id
    AND account.channel = 'bank_transfer'
    AND account.id <> v_account.id
    AND account.active IS TRUE;

  UPDATE public.p2p_beneficiary_accounts AS account
  SET active = true,
      verified_at = now(),
      verified_by = auth.uid(),
      updated_at = now()
  WHERE account.id = v_account.id;

  INSERT INTO public.p2p_audit_logs (beneficiary_id, actor_id, action, metadata)
  VALUES (
    v_beneficiary.id,
    auth.uid(),
    'beneficiary.bank_account.verified',
    jsonb_build_object(
      'account_id', v_account.id,
      'evidence_reference', btrim(p_evidence_reference),
      'reviewer_note', nullif(btrim(p_reviewer_note), '')
    )
  );

  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_p2p_beneficiary_bank_account(text, text, text, numeric)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_p2p_beneficiary_bank_account(text, text, text, numeric)
  TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_verify_p2p_bank_account(uuid, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_verify_p2p_bank_account(uuid, text, text)
  TO authenticated, service_role;

COMMIT;
