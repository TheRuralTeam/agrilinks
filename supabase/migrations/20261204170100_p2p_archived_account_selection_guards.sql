-- Archived P2P beneficiary accounts must disappear from pending review,
-- beneficiary self-service and every path that returns live payment instructions.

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
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_p2p_manual_bank_enabled() THEN
    RAISE EXCEPTION 'P2P_COMPLIANCE_POLICY_NOT_ENABLED';
  END IF;
  IF nullif(btrim(p_account_identifier), '') IS NULL
    OR length(btrim(p_account_identifier)) > 100
    OR nullif(btrim(p_account_holder), '') IS NULL
    OR length(btrim(p_account_holder)) > 160 THEN
    RAISE EXCEPTION 'BANK_ACCOUNT_DATA_REQUIRED';
  END IF;
  IF p_max_amount < 0 OR p_max_amount > 1000000000000 THEN
    RAISE EXCEPTION 'INVALID_MAX_AMOUNT';
  END IF;
  IF p_instructions IS NOT NULL AND length(p_instructions) > 500 THEN
    RAISE EXCEPTION 'BANK_INSTRUCTIONS_TOO_LONG';
  END IF;

  SELECT * INTO v_beneficiary
  FROM public.p2p_beneficiaries AS beneficiary
  WHERE beneficiary.user_id = auth.uid()
    AND beneficiary.status = 'active'
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BENEFICIARY_NOT_ACTIVE'; END IF;

  SELECT application.legal_name INTO v_legal_name
  FROM public.p2p_beneficiary_applications AS application
  WHERE application.id = v_beneficiary.application_id;
  IF v_legal_name IS NULL
    OR lower(btrim(v_legal_name)) <> lower(btrim(p_account_holder)) THEN
    RAISE EXCEPTION 'BANK_ACCOUNT_HOLDER_MUST_MATCH_VERIFIED_NAME';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.p2p_beneficiary_accounts AS account
    WHERE account.beneficiary_id = v_beneficiary.id
      AND account.channel = 'bank_transfer'
      AND account.active IS FALSE
      AND account.verified_at IS NULL
      AND account.archived_at IS NULL
  ) THEN
    RAISE EXCEPTION 'BANK_ACCOUNT_REVIEW_ALREADY_PENDING';
  END IF;

  INSERT INTO public.p2p_beneficiary_accounts (
    beneficiary_id, channel, account_identifier, account_holder, currency,
    instructions, max_amount, active, verified_at, verified_by
  ) VALUES (
    v_beneficiary.id, 'bank_transfer', btrim(p_account_identifier),
    btrim(p_account_holder), 'AOA', nullif(btrim(p_instructions), ''),
    coalesce(p_max_amount, 0), false, NULL, NULL
  )
  RETURNING id INTO v_account_id;

  INSERT INTO public.p2p_audit_logs (beneficiary_id, actor_id, action, metadata)
  VALUES (
    v_beneficiary.id, auth.uid(), 'beneficiary.bank_account.submitted',
    jsonb_build_object('account_id', v_account_id, 'currency', 'AOA')
  );

  RETURN v_account_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_list_pending_p2p_bank_accounts()
RETURNS TABLE (
  account_id uuid,
  beneficiary_id uuid,
  user_id uuid,
  legal_name text,
  account_holder text,
  account_identifier text,
  currency text,
  max_amount numeric,
  submitted_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_root_admin(auth.uid())
    OR public.has_admin_permission(auth.uid(), 'manage_payments'::public.admin_permission)
  ) THEN
    RAISE EXCEPTION 'PAYMENT_ADMIN_REQUIRED';
  END IF;
  RETURN QUERY
  SELECT account.id, beneficiary.id, beneficiary.user_id,
    coalesce(application.legal_name, account.account_holder),
    account.account_holder, account.account_identifier, account.currency,
    account.max_amount, account.created_at
  FROM public.p2p_beneficiary_accounts AS account
  JOIN public.p2p_beneficiaries AS beneficiary ON beneficiary.id = account.beneficiary_id
  LEFT JOIN public.p2p_beneficiary_applications AS application ON application.id = beneficiary.application_id
  WHERE account.channel = 'bank_transfer'
    AND account.currency = 'AOA'
    AND account.active IS FALSE
    AND account.verified_at IS NULL
    AND account.archived_at IS NULL
  ORDER BY account.created_at ASC;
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
    RAISE EXCEPTION 'PAYMENT_ADMIN_REQUIRED';
  END IF;
  IF NOT public.is_p2p_manual_bank_enabled() THEN
    RAISE EXCEPTION 'P2P_COMPLIANCE_POLICY_NOT_ENABLED';
  END IF;
  IF nullif(btrim(p_evidence_reference), '') IS NULL
    OR length(btrim(p_evidence_reference)) > 255
    OR (p_reviewer_note IS NOT NULL AND length(p_reviewer_note) > 500) THEN
    RAISE EXCEPTION 'BANK_ACCOUNT_VERIFICATION_EVIDENCE_REQUIRED';
  END IF;

  SELECT * INTO v_account
  FROM public.p2p_beneficiary_accounts AS account
  WHERE account.id = p_account_id
    AND account.channel = 'bank_transfer'
    AND account.currency = 'AOA'
    AND account.active IS FALSE
    AND account.verified_at IS NULL
    AND account.archived_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PENDING_BANK_ACCOUNT_NOT_FOUND'; END IF;

  SELECT * INTO v_beneficiary
  FROM public.p2p_beneficiaries AS beneficiary
  WHERE beneficiary.id = v_account.beneficiary_id
    AND beneficiary.status = 'active'
  FOR UPDATE;
  IF NOT FOUND OR v_beneficiary.user_id = auth.uid() THEN
    RAISE EXCEPTION 'INDEPENDENT_BANK_ACCOUNT_REVIEW_REQUIRED';
  END IF;

  SELECT application.legal_name INTO v_legal_name
  FROM public.p2p_beneficiary_applications AS application
  WHERE application.id = v_beneficiary.application_id;
  IF v_legal_name IS NULL
    OR lower(btrim(v_legal_name)) <> lower(btrim(v_account.account_holder)) THEN
    RAISE EXCEPTION 'BANK_ACCOUNT_HOLDER_MISMATCH';
  END IF;

  UPDATE public.p2p_beneficiary_accounts AS account
  SET active = false, updated_at = now()
  WHERE account.beneficiary_id = v_beneficiary.id
    AND account.channel = 'bank_transfer'
    AND account.id <> v_account.id
    AND account.active IS TRUE
    AND account.archived_at IS NULL;

  UPDATE public.p2p_beneficiary_accounts AS account
  SET active = true, verified_at = now(), verified_by = auth.uid(), updated_at = now()
  WHERE account.id = v_account.id
    AND account.archived_at IS NULL;

  IF NOT FOUND THEN RAISE EXCEPTION 'PENDING_BANK_ACCOUNT_NOT_FOUND'; END IF;

  INSERT INTO public.p2p_audit_logs (beneficiary_id, actor_id, action, metadata)
  VALUES (
    v_beneficiary.id, auth.uid(), 'beneficiary.bank_account.verified',
    jsonb_build_object(
      'account_id', v_account.id,
      'evidence_reference', btrim(p_evidence_reference),
      'reviewer_note', nullif(btrim(p_reviewer_note), '')
    )
  );

  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_p2p_order_payment_instructions(p_p2p_order_id uuid)
RETURNS TABLE (
  id uuid,
  beneficiary_id uuid,
  channel text,
  account_identifier text,
  account_holder text,
  currency text,
  instructions text,
  beneficiary_legal_name text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.p2p_orders AS order_row
    WHERE order_row.id = p_p2p_order_id
      AND order_row.buyer_id = auth.uid()
      AND order_row.status = 'payment_pending'
      AND order_row.payment_channel = 'bank_transfer'
      AND order_row.currency = 'AOA'
      AND order_row.beneficiary_account_id IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'P2P_PAYMENT_INSTRUCTIONS_FORBIDDEN';
  END IF;

  RETURN QUERY
  SELECT account.id, account.beneficiary_id, account.channel,
    account.account_identifier, account.account_holder, account.currency,
    account.instructions, application.legal_name
  FROM public.p2p_orders AS order_row
  JOIN public.p2p_beneficiary_accounts AS account
    ON account.id = order_row.beneficiary_account_id
    AND account.beneficiary_id = order_row.beneficiary_id
    AND account.channel = 'bank_transfer'
    AND account.currency = 'AOA'
    AND account.verified_at IS NOT NULL
    AND account.archived_at IS NULL
  JOIN public.p2p_beneficiaries AS beneficiary
    ON beneficiary.id = account.beneficiary_id
    AND beneficiary.status = 'active'
  JOIN public.p2p_beneficiary_applications AS application
    ON application.id = beneficiary.application_id
  WHERE order_row.id = p_p2p_order_id
    AND order_row.buyer_id = auth.uid()
    AND order_row.status = 'payment_pending';
END;
$function$;

NOTIFY pgrst, 'reload schema';
