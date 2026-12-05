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

-- Matching must lock the exact active destination row. If archive wins the
-- lock, the predicate is rechecked and the archived row is excluded; if matching
-- wins, the archive RPC waits and then sees the newly-created offered match.
CREATE OR REPLACE FUNCTION public.create_p2p_order(
  p_pre_order_id uuid,
  p_payment_channel text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_order public.pre_orders%rowtype;
  v_freight public.freight_loads%rowtype;
  v_order_id uuid;
  v_intent_id uuid;
  v_amount numeric;
  v_count integer := 0;
  v_b record;
  v_key uuid := gen_random_uuid();
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF p_payment_channel NOT IN ('bank_transfer', 'multicaixa_express', 'unitel_money', 'afrimoney', 'paypay') THEN
    RAISE EXCEPTION 'INVALID_PAYMENT_CHANNEL';
  END IF;

  SELECT * INTO v_order
  FROM public.pre_orders AS po
  WHERE po.id = p_pre_order_id AND po.status = 'accepted'
    AND coalesce(po.payment_status, 'unpaid') = 'unpaid'
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PRE_ORDER_NOT_READY'; END IF;
  IF v_order.user_id <> auth.uid() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  SELECT * INTO v_freight
  FROM public.freight_loads AS fl
  WHERE fl.pre_order_id = p_pre_order_id
    AND fl.driver_quote_status = 'approved'
    AND fl.buyer_quote_approved IS TRUE
    AND fl.driver_id IS NOT NULL
  ORDER BY fl.created_at DESC
  LIMIT 1
  FOR SHARE;
  IF NOT FOUND OR v_freight.driver_offered_price IS NULL OR v_freight.driver_offered_price <= 0 THEN
    RAISE EXCEPTION 'FREIGHT_NEGOTIATION_NOT_CLOSED';
  END IF;

  v_amount := coalesce(v_order.total_price, v_order.unit_price * v_order.quantity) + v_freight.driver_offered_price;
  IF v_amount <= 0 THEN RAISE EXCEPTION 'INVALID_PAYMENT_AMOUNT'; END IF;
  IF EXISTS (
    SELECT 1 FROM public.p2p_orders AS o
    WHERE o.pre_order_id = p_pre_order_id
      AND o.status NOT IN ('cancelled', 'expired', 'rejected', 'refunded')
  ) THEN RAISE EXCEPTION 'P2P_ORDER_ALREADY_EXISTS'; END IF;

  INSERT INTO public.p2p_orders(buyer_id, pre_order_id, amount, currency, payment_channel, status, expires_at)
  VALUES(auth.uid(), p_pre_order_id, v_amount, 'AOA', p_payment_channel, 'matching', now() + interval '15 minutes')
  RETURNING id INTO v_order_id;

  INSERT INTO public.payment_intents(
    user_id, provider_id, idempotency_key, amount, currency, status, expires_at,
    purpose, description, provider_payload, pre_order_id
  ) VALUES (
    auth.uid(), 'agrilink_authorized_recipient', v_key, v_amount, 'AOA', 'created',
    now() + interval '15 minutes', 'p2p_payment', 'Pagamento P2P AgriLink (produto + transporte)',
    jsonb_build_object('p2p_order_id', v_order_id, 'payment_channel', p_payment_channel), p_pre_order_id
  ) RETURNING id INTO v_intent_id;

  INSERT INTO public.payment_attempts(payment_intent_id, provider_id, attempt_number, status, request_payload)
  VALUES(v_intent_id, 'agrilink_authorized_recipient', 1, 'created',
    jsonb_build_object('p2p_order_id', v_order_id, 'payment_channel', p_payment_channel));
  UPDATE public.p2p_orders SET payment_intent_id = v_intent_id WHERE id = v_order_id;

  FOR v_b IN
    SELECT b.id AS beneficiary_id, coalesce(r.score, 0) AS score, b.completion_rate, b.average_completion_seconds
    FROM public.p2p_beneficiaries AS b
    JOIN public.p2p_beneficiary_accounts AS a
      ON a.beneficiary_id = b.id
      AND a.channel = p_payment_channel
      AND a.active IS TRUE
      AND a.verified_at IS NOT NULL
      AND a.archived_at IS NULL
    LEFT JOIN public.p2p_reputation AS r ON r.beneficiary_id = b.id
    WHERE b.status = 'active' AND b.availability_status = 'online' AND b.user_id <> auth.uid()
      AND (b.per_transaction_limit = 0 OR b.per_transaction_limit >= v_amount)
      AND (a.max_amount = 0 OR a.max_amount >= v_amount)
      AND (SELECT count(*) FROM public.p2p_orders AS o WHERE o.beneficiary_id = b.id
        AND o.status IN ('accepted', 'payment_pending', 'payment_submitted', 'payment_detected', 'under_review')) < b.simultaneous_limit
      AND (b.daily_limit = 0 OR coalesce((SELECT sum(o.amount) FROM public.p2p_orders AS o
        WHERE o.beneficiary_id = b.id AND o.created_at >= date_trunc('day', now())
          AND o.status NOT IN ('cancelled', 'expired', 'rejected', 'refunded')), 0) + v_amount <= b.daily_limit)
      AND (b.monthly_limit = 0 OR coalesce((SELECT sum(o.amount) FROM public.p2p_orders AS o
        WHERE o.beneficiary_id = b.id AND o.created_at >= date_trunc('month', now())
          AND o.status NOT IN ('cancelled', 'expired', 'rejected', 'refunded')), 0) + v_amount <= b.monthly_limit)
    ORDER BY coalesce(r.score, 0) DESC, b.completion_rate DESC, b.average_completion_seconds ASC, b.updated_at ASC
    LIMIT 5
    FOR SHARE OF a
  LOOP
    INSERT INTO public.p2p_matches(p2p_order_id, beneficiary_id, score)
    VALUES(v_order_id, v_b.beneficiary_id, (v_b.score * 0.7) + (v_b.completion_rate * 0.3));
    v_count := v_count + 1;
  END LOOP;

  IF v_count > 0 THEN
    UPDATE public.p2p_orders SET status = 'offered', updated_at = now() WHERE id = v_order_id;
  END IF;
  INSERT INTO public.p2p_transaction_events(p2p_order_id, event_type, to_status, actor_id, metadata)
  VALUES(v_order_id, 'p2p.order.created', CASE WHEN v_count > 0 THEN 'offered' ELSE 'matching' END,
    auth.uid(), jsonb_build_object('matches', v_count, 'payment_intent_id', v_intent_id, 'freight_included', true));

  RETURN v_order_id;
END;
$function$;

