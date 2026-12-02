ALTER TABLE public.p2p_orders
  ADD COLUMN IF NOT EXISTS bank_credit_reference text,
  ADD COLUMN IF NOT EXISTS bank_evidence_reference text,
  ADD COLUMN IF NOT EXISTS bank_credited_amount numeric(15, 2),
  ADD COLUMN IF NOT EXISTS bank_credited_at timestamptz,
  ADD COLUMN IF NOT EXISTS bank_reconciled_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS bank_reconciled_at timestamptz;

ALTER TABLE public.p2p_orders
  DROP CONSTRAINT IF EXISTS p2p_orders_bank_reconciliation_amount_check,
  ADD CONSTRAINT p2p_orders_bank_reconciliation_amount_check
    CHECK (bank_credited_amount IS NULL OR bank_credited_amount > 0);

ALTER TABLE public.p2p_beneficiaries
  ADD COLUMN IF NOT EXISTS verification_level smallint NOT NULL DEFAULT 0;

ALTER TABLE public.p2p_beneficiaries
  DROP CONSTRAINT IF EXISTS p2p_beneficiaries_verification_level_check,
  ADD CONSTRAINT p2p_beneficiaries_verification_level_check
    CHECK (verification_level BETWEEN 0 AND 3);

CREATE TABLE IF NOT EXISTS public.p2p_manual_bank_configuration (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  enabled boolean NOT NULL DEFAULT false,
  compliance_policy_reference text,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (compliance_policy_reference IS NULL OR length(btrim(compliance_policy_reference)) BETWEEN 1 AND 255),
  CHECK (NOT enabled OR compliance_policy_reference IS NOT NULL)
);

INSERT INTO public.p2p_manual_bank_configuration(singleton, enabled)
VALUES (true, false)
ON CONFLICT (singleton) DO NOTHING;

REVOKE ALL ON public.p2p_manual_bank_configuration FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.is_p2p_manual_bank_enabled()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT coalesce((
    SELECT configuration.enabled
    FROM public.p2p_manual_bank_configuration AS configuration
    WHERE configuration.singleton IS TRUE
  ), false);
$function$;

CREATE OR REPLACE FUNCTION public.admin_configure_p2p_manual_bank(
  p_enabled boolean,
  p_compliance_policy_reference text
)
RETURNS boolean
LANGUAGE plpgsql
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
  IF p_enabled IS TRUE
    AND nullif(btrim(p_compliance_policy_reference), '') IS NULL THEN
    RAISE EXCEPTION 'COMPLIANCE_POLICY_REFERENCE_REQUIRED';
  END IF;
  IF p_enabled IS TRUE AND NOT public.is_root_admin(auth.uid()) THEN
    RAISE EXCEPTION 'ROOT_ADMIN_REQUIRED_TO_ENABLE_P2P';
  END IF;
  IF p_compliance_policy_reference IS NOT NULL
    AND length(btrim(p_compliance_policy_reference)) > 255 THEN
    RAISE EXCEPTION 'COMPLIANCE_POLICY_REFERENCE_TOO_LONG';
  END IF;

  INSERT INTO public.p2p_manual_bank_configuration (
    singleton, enabled, compliance_policy_reference, updated_by, updated_at
  ) VALUES (
    true, p_enabled, nullif(btrim(p_compliance_policy_reference), ''),
    auth.uid(), now()
  )
  ON CONFLICT (singleton) DO UPDATE
  SET enabled = EXCLUDED.enabled,
    compliance_policy_reference = EXCLUDED.compliance_policy_reference,
    updated_by = EXCLUDED.updated_by,
    updated_at = EXCLUDED.updated_at;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_set_p2p_verification_level(
  p_beneficiary_id uuid,
  p_verification_level smallint,
  p_evidence_reference text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_beneficiary public.p2p_beneficiaries%rowtype;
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
  IF p_verification_level IS NULL OR p_verification_level NOT BETWEEN 1 AND 3
    OR nullif(btrim(p_evidence_reference), '') IS NULL
    OR length(btrim(p_evidence_reference)) > 255 THEN
    RAISE EXCEPTION 'P2P_VERIFICATION_LEVEL_EVIDENCE_REQUIRED';
  END IF;

  SELECT * INTO v_beneficiary
  FROM public.p2p_beneficiaries AS beneficiary
  WHERE beneficiary.id = p_beneficiary_id
    AND beneficiary.status = 'active'
  FOR UPDATE;
  IF NOT FOUND OR v_beneficiary.user_id = auth.uid() THEN
    RAISE EXCEPTION 'INDEPENDENT_BENEFICIARY_VERIFICATION_REQUIRED';
  END IF;

  UPDATE public.p2p_beneficiaries
  SET verification_level = p_verification_level,
    per_transaction_limit = CASE p_verification_level
      WHEN 1 THEN 1000000
      WHEN 2 THEN 5000000
      WHEN 3 THEN 60000000000
    END,
    daily_limit = CASE p_verification_level
      WHEN 1 THEN 10000000
      WHEN 2 THEN 100000000
      WHEN 3 THEN 90000000000
    END,
    monthly_limit = 0,
    simultaneous_limit = 3,
    updated_at = now()
  WHERE id = p_beneficiary_id;

  INSERT INTO public.p2p_audit_logs (beneficiary_id, actor_id, action, metadata)
  VALUES (
    p_beneficiary_id, auth.uid(), 'beneficiary.verification_level.assigned',
    jsonb_build_object(
      'verification_level', p_verification_level,
      'evidence_reference', btrim(p_evidence_reference)
    )
  );
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_list_p2p_manual_bank_status()
RETURNS TABLE (enabled boolean, compliance_policy_reference text)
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
  SELECT configuration.enabled, configuration.compliance_policy_reference
  FROM public.p2p_manual_bank_configuration AS configuration
  WHERE configuration.singleton IS TRUE;
END;
$function$;

CREATE OR REPLACE FUNCTION public.enforce_p2p_beneficiary_compliance_gate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NEW.status = 'active' THEN
    IF TG_OP = 'INSERT' THEN
      IF NOT public.is_p2p_manual_bank_enabled() THEN
        RAISE EXCEPTION 'P2P_COMPLIANCE_POLICY_NOT_ENABLED';
      END IF;
    ELSIF OLD.status IS DISTINCT FROM 'active'
      AND NOT public.is_p2p_manual_bank_enabled() THEN
      RAISE EXCEPTION 'P2P_COMPLIANCE_POLICY_NOT_ENABLED';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_enforce_p2p_beneficiary_compliance_gate ON public.p2p_beneficiaries;
CREATE TRIGGER trg_enforce_p2p_beneficiary_compliance_gate
  BEFORE INSERT OR UPDATE ON public.p2p_beneficiaries
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_p2p_beneficiary_compliance_gate();

CREATE OR REPLACE FUNCTION public.enforce_p2p_application_compliance_gate()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NOT public.is_p2p_manual_bank_enabled() THEN
    RAISE EXCEPTION 'P2P_COMPLIANCE_POLICY_NOT_ENABLED';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_enforce_p2p_application_compliance_gate ON public.p2p_beneficiary_applications;
CREATE TRIGGER trg_enforce_p2p_application_compliance_gate
  BEFORE INSERT ON public.p2p_beneficiary_applications
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_p2p_application_compliance_gate();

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
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_root_admin(auth.uid())
    OR public.has_admin_permission(auth.uid(), 'manage_payments'::public.admin_permission)
  ) THEN
    RAISE EXCEPTION 'PAYMENT_ADMIN_REQUIRED';
  END IF;
  IF p_decision NOT IN ('approved', 'rejected', 'under_review', 'suspended') THEN
    RAISE EXCEPTION 'INVALID_DECISION';
  END IF;
  SELECT * INTO v_application
  FROM public.p2p_beneficiary_applications AS application
  WHERE application.id = p_application_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'APPLICATION_NOT_FOUND'; END IF;

  IF p_decision = 'approved' THEN
    IF NOT public.is_p2p_manual_bank_enabled() THEN
      RAISE EXCEPTION 'P2P_COMPLIANCE_POLICY_NOT_ENABLED';
    END IF;
    IF v_application.user_id = auth.uid()
      OR p_verification_level IS NULL
      OR p_verification_level NOT BETWEEN 1 AND 3
      OR nullif(btrim(p_evidence_reference), '') IS NULL
      OR length(btrim(p_evidence_reference)) > 255 THEN
      RAISE EXCEPTION 'INDEPENDENT_KYC_REVIEW_REQUIRED';
    END IF;
  END IF;

  v_beneficiary_id := public.admin_review_p2p_beneficiary_application(
    p_application_id,
    p_decision,
    p_reason,
    0,
    0,
    0,
    3
  );

  IF p_decision = 'approved' THEN
    UPDATE public.p2p_beneficiaries
    SET verification_level = p_verification_level,
      per_transaction_limit = CASE p_verification_level
        WHEN 1 THEN 1000000
        WHEN 2 THEN 5000000
        WHEN 3 THEN 60000000000
      END,
      daily_limit = CASE p_verification_level
        WHEN 1 THEN 10000000
        WHEN 2 THEN 100000000
        WHEN 3 THEN 90000000000
      END,
      monthly_limit = 0,
      simultaneous_limit = 3,
      updated_at = now()
    WHERE id = v_beneficiary_id;

    INSERT INTO public.p2p_audit_logs (beneficiary_id, actor_id, action, metadata)
    VALUES (
      v_beneficiary_id, auth.uid(), 'beneficiary.kyc.reviewed',
      jsonb_build_object(
        'application_id', p_application_id,
        'verification_level', p_verification_level,
        'evidence_reference', btrim(p_evidence_reference)
      )
    );
  END IF;

  RETURN v_beneficiary_id;
END;
$function$;

CREATE UNIQUE INDEX IF NOT EXISTS ux_p2p_bank_credit_reference_per_account
  ON public.p2p_orders(beneficiary_account_id, bank_credit_reference)
  WHERE bank_credit_reference IS NOT NULL;

CREATE OR REPLACE FUNCTION public.enforce_p2p_manual_bank_order()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_account public.p2p_beneficiary_accounts%rowtype;
  v_beneficiary public.p2p_beneficiaries%rowtype;
  v_daily_count bigint;
  v_monthly_count bigint;
  v_daily_amount numeric;
  v_per_transaction_limit numeric;
  v_daily_amount_limit numeric;
  v_daily_count_limit bigint;
  v_monthly_count_limit bigint;
  v_open_count bigint;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT public.is_p2p_manual_bank_enabled() THEN
      RAISE EXCEPTION 'P2P_COMPLIANCE_POLICY_NOT_ENABLED';
    END IF;
    IF NEW.payment_channel IS DISTINCT FROM 'bank_transfer'
      OR NEW.currency IS DISTINCT FROM 'AOA' THEN
      RAISE EXCEPTION 'P2P_BANK_TRANSFER_ONLY';
    END IF;
    NEW.expires_at := now() + interval '24 hours';
  ELSIF NEW.payment_channel IS DISTINCT FROM OLD.payment_channel
    OR NEW.currency IS DISTINCT FROM OLD.currency THEN
    IF NEW.payment_channel IS DISTINCT FROM 'bank_transfer'
      OR NEW.currency IS DISTINCT FROM 'AOA' THEN
      RAISE EXCEPTION 'P2P_BANK_TRANSFER_ONLY';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE'
    AND NEW.beneficiary_account_id IS DISTINCT FROM OLD.beneficiary_account_id
    AND NEW.beneficiary_account_id IS NOT NULL THEN
    IF NOT public.is_p2p_manual_bank_enabled() THEN
      RAISE EXCEPTION 'P2P_COMPLIANCE_POLICY_NOT_ENABLED';
    END IF;

    SELECT * INTO v_beneficiary
    FROM public.p2p_beneficiaries AS beneficiary
    WHERE beneficiary.id = NEW.beneficiary_id
      AND beneficiary.status = 'active'
      AND beneficiary.verification_level BETWEEN 1 AND 3
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'P2P_BENEFICIARY_VERIFICATION_REQUIRED';
    END IF;

    SELECT * INTO v_account
    FROM public.p2p_beneficiary_accounts AS account
    WHERE account.id = NEW.beneficiary_account_id
      AND account.beneficiary_id = NEW.beneficiary_id
      AND account.channel = 'bank_transfer'
      AND account.currency = 'AOA'
      AND account.active IS TRUE
      AND account.verified_at IS NOT NULL
    FOR SHARE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'P2P_BANK_ACCOUNT_NOT_VERIFIED';
    END IF;

    v_per_transaction_limit := CASE v_beneficiary.verification_level
      WHEN 1 THEN 1000000
      WHEN 2 THEN 5000000
      WHEN 3 THEN 60000000000
    END;
    v_daily_amount_limit := CASE v_beneficiary.verification_level
      WHEN 1 THEN 10000000
      WHEN 2 THEN 100000000
      WHEN 3 THEN 90000000000
    END;
    v_daily_count_limit := CASE v_beneficiary.verification_level
      WHEN 1 THEN 10
      WHEN 2 THEN 35
      WHEN 3 THEN 30000
    END;
    v_monthly_count_limit := CASE v_beneficiary.verification_level
      WHEN 1 THEN 15
      WHEN 2 THEN 35
      WHEN 3 THEN 30000
    END;

    IF NEW.amount > v_per_transaction_limit
      OR (v_account.max_amount > 0 AND NEW.amount > v_account.max_amount) THEN
      RAISE EXCEPTION 'P2P_VERIFICATION_LEVEL_TRANSACTION_LIMIT';
    END IF;

    SELECT count(*), coalesce(sum(order_row.amount), 0)
    INTO v_daily_count, v_daily_amount
    FROM public.p2p_orders AS order_row
    WHERE order_row.beneficiary_id = NEW.beneficiary_id
      AND order_row.created_at >= date_trunc('day', now());

    SELECT count(*) INTO v_monthly_count
    FROM public.p2p_orders AS order_row
    WHERE order_row.beneficiary_id = NEW.beneficiary_id
      AND order_row.created_at >= date_trunc('month', now());

    SELECT count(*) INTO v_open_count
    FROM public.p2p_orders AS order_row
    WHERE order_row.beneficiary_id = NEW.beneficiary_id
      AND order_row.status IN ('accepted', 'payment_pending', 'payment_submitted', 'payment_detected', 'under_review');

    IF v_daily_count + 1 > v_daily_count_limit
      OR v_monthly_count + 1 > v_monthly_count_limit
      OR v_daily_amount + NEW.amount > v_daily_amount_limit
      OR v_open_count + 1 > least(coalesce(v_beneficiary.simultaneous_limit, 3), 3) THEN
      RAISE EXCEPTION 'P2P_VERIFICATION_LEVEL_VELOCITY_LIMIT';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE'
    AND NEW.status = 'completed'
    AND OLD.status IS DISTINCT FROM 'completed'
    AND (
      NEW.bank_credit_reference IS NULL
      OR NEW.bank_evidence_reference IS NULL
      OR NEW.bank_credited_amount IS DISTINCT FROM NEW.amount
      OR NEW.bank_credited_at IS NULL
      OR NEW.bank_reconciled_by IS NULL
      OR NEW.bank_reconciled_at IS NULL
    ) THEN
    RAISE EXCEPTION 'P2P_COMPLETION_REQUIRES_BANK_RECONCILIATION';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_enforce_p2p_manual_bank_order ON public.p2p_orders;
DROP TRIGGER IF EXISTS trg_enforce_p2p_manual_bank_order_insert ON public.p2p_orders;
DROP TRIGGER IF EXISTS trg_enforce_p2p_manual_bank_order_update ON public.p2p_orders;
CREATE TRIGGER trg_enforce_p2p_manual_bank_order_insert
  BEFORE INSERT ON public.p2p_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_p2p_manual_bank_order();
CREATE TRIGGER trg_enforce_p2p_manual_bank_order_update
  BEFORE UPDATE OF payment_channel, currency, beneficiary_account_id, status
  ON public.p2p_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_p2p_manual_bank_order();

CREATE OR REPLACE FUNCTION public.enforce_p2p_bank_payment_intent()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NEW.purpose = 'p2p_payment'
    AND NEW.provider_id = 'agrilink_authorized_recipient' THEN
    IF NOT public.is_p2p_manual_bank_enabled() THEN
      RAISE EXCEPTION 'P2P_COMPLIANCE_POLICY_NOT_ENABLED';
    END IF;
    IF NEW.currency IS DISTINCT FROM 'AOA'
      OR NEW.provider_payload->>'payment_channel' IS DISTINCT FROM 'bank_transfer' THEN
      RAISE EXCEPTION 'P2P_BANK_TRANSFER_ONLY';
    END IF;
    NEW.expires_at := now() + interval '24 hours';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_enforce_p2p_bank_payment_intent ON public.payment_intents;
CREATE TRIGGER trg_enforce_p2p_bank_payment_intent
  BEFORE INSERT ON public.payment_intents
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_p2p_bank_payment_intent();

CREATE OR REPLACE FUNCTION public.create_p2p_order(p_pre_order_id uuid, p_payment_channel text)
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
  IF NOT public.is_p2p_manual_bank_enabled() THEN
    RAISE EXCEPTION 'P2P_COMPLIANCE_POLICY_NOT_ENABLED';
  END IF;
  IF p_payment_channel IS DISTINCT FROM 'bank_transfer' THEN
    RAISE EXCEPTION 'P2P_BANK_TRANSFER_ONLY';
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
    SELECT 1 FROM public.p2p_orders AS order_row
    WHERE order_row.pre_order_id = p_pre_order_id
      AND order_row.status NOT IN ('cancelled', 'expired', 'rejected', 'refunded')
  ) THEN RAISE EXCEPTION 'P2P_ORDER_ALREADY_EXISTS'; END IF;

  INSERT INTO public.p2p_orders (
    buyer_id, pre_order_id, amount, currency, payment_channel, status, expires_at
  ) VALUES (
    auth.uid(), p_pre_order_id, v_amount, 'AOA', 'bank_transfer', 'matching',
    now() + interval '24 hours'
  )
  RETURNING id INTO v_order_id;

  INSERT INTO public.payment_intents (
    user_id, provider_id, idempotency_key, amount, currency, status, expires_at,
    purpose, description, provider_payload, pre_order_id
  ) VALUES (
    auth.uid(), 'agrilink_authorized_recipient', v_key, v_amount, 'AOA', 'created',
    now() + interval '24 hours', 'p2p_payment',
    'Transferência bancária P2P AgriLink (produto + transporte)',
    jsonb_build_object('p2p_order_id', v_order_id, 'payment_channel', 'bank_transfer'),
    p_pre_order_id
  )
  RETURNING id INTO v_intent_id;

  INSERT INTO public.payment_attempts (
    payment_intent_id, provider_id, attempt_number, status, request_payload
  ) VALUES (
    v_intent_id, 'agrilink_authorized_recipient', 1, 'created',
    jsonb_build_object('p2p_order_id', v_order_id, 'payment_channel', 'bank_transfer')
  );
  UPDATE public.p2p_orders SET payment_intent_id = v_intent_id WHERE id = v_order_id;

  FOR v_b IN
    SELECT beneficiary.id AS beneficiary_id, coalesce(reputation.score, 0) AS score,
      beneficiary.completion_rate, beneficiary.average_completion_seconds
    FROM public.p2p_beneficiaries AS beneficiary
    JOIN LATERAL (
      SELECT bank_account.max_amount
      FROM public.p2p_beneficiary_accounts AS bank_account
      WHERE bank_account.beneficiary_id = beneficiary.id
        AND bank_account.channel = 'bank_transfer'
        AND bank_account.currency = 'AOA'
        AND bank_account.active IS TRUE
        AND bank_account.verified_at IS NOT NULL
        AND (bank_account.max_amount = 0 OR bank_account.max_amount >= v_amount)
      ORDER BY bank_account.updated_at DESC
      LIMIT 1
    ) AS account ON true
    LEFT JOIN public.p2p_reputation AS reputation
      ON reputation.beneficiary_id = beneficiary.id
    WHERE beneficiary.status = 'active'
      AND beneficiary.availability_status = 'online'
      AND beneficiary.user_id <> auth.uid()
      AND beneficiary.verification_level BETWEEN 1 AND 3
      AND v_amount <= CASE beneficiary.verification_level
        WHEN 1 THEN 1000000 WHEN 2 THEN 5000000 WHEN 3 THEN 60000000000 END
      AND v_amount <= CASE beneficiary.verification_level
        WHEN 1 THEN 10000000 WHEN 2 THEN 100000000 WHEN 3 THEN 90000000000 END
      AND (
        SELECT count(*) FROM public.p2p_orders AS active_order
        WHERE active_order.beneficiary_id = beneficiary.id
          AND active_order.status IN ('accepted', 'payment_pending', 'payment_submitted', 'payment_detected', 'under_review')
      ) < least(coalesce(beneficiary.simultaneous_limit, 3), 3)
      AND coalesce((
        SELECT sum(daily_order.amount) FROM public.p2p_orders AS daily_order
        WHERE daily_order.beneficiary_id = beneficiary.id
          AND daily_order.created_at >= date_trunc('day', now())
      ), 0) + v_amount <= CASE beneficiary.verification_level
        WHEN 1 THEN 10000000 WHEN 2 THEN 100000000 WHEN 3 THEN 90000000000 END
      AND (
        SELECT count(*) FROM public.p2p_orders AS daily_order
        WHERE daily_order.beneficiary_id = beneficiary.id
          AND daily_order.created_at >= date_trunc('day', now())
      ) < CASE beneficiary.verification_level
        WHEN 1 THEN 10 WHEN 2 THEN 35 WHEN 3 THEN 30000 END
      AND (
        SELECT count(*) FROM public.p2p_orders AS monthly_order
        WHERE monthly_order.beneficiary_id = beneficiary.id
          AND monthly_order.created_at >= date_trunc('month', now())
      ) < CASE beneficiary.verification_level
        WHEN 1 THEN 15 WHEN 2 THEN 35 WHEN 3 THEN 30000 END
    ORDER BY coalesce(reputation.score, 0) DESC,
      beneficiary.completion_rate DESC,
      beneficiary.average_completion_seconds ASC,
      beneficiary.updated_at ASC
    LIMIT 5
  LOOP
    INSERT INTO public.p2p_matches(p2p_order_id, beneficiary_id, score)
    VALUES (
      v_order_id,
      v_b.beneficiary_id,
      (v_b.score * 0.7) + (v_b.completion_rate * 0.3)
    );
    v_count := v_count + 1;
  END LOOP;

  IF v_count > 0 THEN
    UPDATE public.p2p_orders SET status = 'offered', updated_at = now() WHERE id = v_order_id;
  END IF;
  INSERT INTO public.p2p_transaction_events (
    p2p_order_id, event_type, to_status, actor_id, metadata
  ) VALUES (
    v_order_id, 'p2p.order.created',
    CASE WHEN v_count > 0 THEN 'offered' ELSE 'matching' END,
    auth.uid(),
    jsonb_build_object('matches', v_count, 'payment_intent_id', v_intent_id, 'freight_included', true)
  );

  RETURN v_order_id;
END;
$function$;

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
  SELECT account.id, beneficiary.id, beneficiary.user_id, application.legal_name,
    account.account_holder, account.account_identifier, account.currency,
    account.max_amount, account.created_at
  FROM public.p2p_beneficiary_accounts AS account
  JOIN public.p2p_beneficiaries AS beneficiary ON beneficiary.id = account.beneficiary_id
  JOIN public.p2p_beneficiary_applications AS application ON application.id = beneficiary.application_id
  WHERE account.channel = 'bank_transfer'
    AND account.currency = 'AOA'
    AND account.active IS FALSE
    AND account.verified_at IS NULL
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
    AND account.active IS TRUE;

  UPDATE public.p2p_beneficiary_accounts AS account
  SET active = true, verified_at = now(), verified_by = auth.uid(), updated_at = now()
  WHERE account.id = v_account.id;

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
  instructions text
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
    account.instructions
  FROM public.p2p_orders AS order_row
  JOIN public.p2p_beneficiary_accounts AS account
    ON account.id = order_row.beneficiary_account_id
    AND account.beneficiary_id = order_row.beneficiary_id
    AND account.channel = 'bank_transfer'
    AND account.currency = 'AOA'
    AND account.verified_at IS NOT NULL
  WHERE order_row.id = p_p2p_order_id
    AND order_row.buyer_id = auth.uid()
    AND order_row.status = 'payment_pending';
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_reconcile_complete_p2p_order(
  p_p2p_order_id uuid,
  p_bank_credit_reference text,
  p_credited_amount numeric,
  p_credited_at timestamptz,
  p_evidence_reference text,
  p_reviewer_note text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_order public.p2p_orders%rowtype;
  v_intent public.payment_intents%rowtype;
  v_updated integer;
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_root_admin(auth.uid())
    OR public.has_admin_permission(auth.uid(), 'manage_payments'::public.admin_permission)
  ) THEN
    RAISE EXCEPTION 'PAYMENT_ADMIN_REQUIRED';
  END IF;
  IF nullif(btrim(p_bank_credit_reference), '') IS NULL
    OR length(btrim(p_bank_credit_reference)) > 160
    OR nullif(btrim(p_evidence_reference), '') IS NULL
    OR length(btrim(p_evidence_reference)) > 255
    OR p_credited_amount IS NULL
    OR p_credited_at IS NULL
    OR p_credited_at > now() + interval '5 minutes'
    OR (p_reviewer_note IS NOT NULL AND length(p_reviewer_note) > 500) THEN
    RAISE EXCEPTION 'BANK_RECONCILIATION_DATA_REQUIRED';
  END IF;

  SELECT * INTO v_order
  FROM public.p2p_orders AS order_row
  WHERE order_row.id = p_p2p_order_id
    AND order_row.status IN ('payment_detected', 'under_review')
    AND order_row.payment_channel = 'bank_transfer'
    AND order_row.currency = 'AOA'
    AND order_row.pre_order_id IS NOT NULL
    AND order_row.payment_intent_id IS NOT NULL
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'P2P_ORDER_NOT_READY_FOR_RECONCILIATION'; END IF;
  IF v_order.buyer_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.p2p_beneficiaries AS beneficiary
      WHERE beneficiary.id = v_order.beneficiary_id
        AND beneficiary.user_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.pre_orders AS pre_order
      JOIN public.products AS product ON product.id = pre_order.product_id
      WHERE pre_order.id = v_order.pre_order_id
        AND product.user_id = auth.uid()
    ) THEN
    RAISE EXCEPTION 'INDEPENDENT_BANK_RECONCILIATION_REQUIRED';
  END IF;
  IF p_credited_amount <> v_order.amount OR p_credited_at < v_order.created_at THEN
    RAISE EXCEPTION 'BANK_CREDIT_AMOUNT_OR_DATE_MISMATCH';
  END IF;

  SELECT * INTO v_intent
  FROM public.payment_intents AS intent
  WHERE intent.id = v_order.payment_intent_id
    AND intent.user_id = v_order.buyer_id
    AND intent.pre_order_id = v_order.pre_order_id
    AND intent.purpose = 'p2p_payment'
    AND intent.amount = v_order.amount
    AND intent.currency = v_order.currency
    AND intent.status = 'processing'
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'P2P_PAYMENT_INTENT_NOT_READY'; END IF;

  UPDATE public.payment_intents
  SET status = 'succeeded', succeeded_at = now(), completed_at = now(),
    updated_at = now()
  WHERE id = v_intent.id AND status = 'processing';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN RAISE EXCEPTION 'P2P_PAYMENT_INTENT_UPDATE_FAILED'; END IF;

  UPDATE public.payment_attempts
  SET status = 'succeeded', completed_at = now(), updated_at = now()
  WHERE payment_intent_id = v_intent.id AND attempt_number = 1
    AND status = 'processing';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN RAISE EXCEPTION 'P2P_PAYMENT_ATTEMPT_UPDATE_FAILED'; END IF;

  UPDATE public.p2p_orders
  SET status = 'completed', completed_at = now(),
    bank_credit_reference = btrim(p_bank_credit_reference),
    bank_evidence_reference = btrim(p_evidence_reference),
    bank_credited_amount = p_credited_amount,
    bank_credited_at = p_credited_at,
    bank_reconciled_by = auth.uid(),
    bank_reconciled_at = now(),
    beneficiary_note = coalesce(nullif(btrim(p_reviewer_note), ''), beneficiary_note),
    updated_at = now()
  WHERE id = v_order.id;

  UPDATE public.pre_orders
  SET payment_status = 'paid', updated_at = now()
  WHERE id = v_order.pre_order_id
    AND user_id = v_order.buyer_id
    AND coalesce(payment_status, 'unpaid') = 'unpaid';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN RAISE EXCEPTION 'PRE_ORDER_PAYMENT_UPDATE_FAILED'; END IF;

  UPDATE public.p2p_beneficiaries
  SET completed_count = completed_count + 1, updated_at = now()
  WHERE id = v_order.beneficiary_id;
  UPDATE public.p2p_reputation
  SET completed_count = completed_count + 1, score = least(100, score + 1),
    updated_at = now()
  WHERE beneficiary_id = v_order.beneficiary_id;

  INSERT INTO public.p2p_transaction_events (
    p2p_order_id, event_type, from_status, to_status, actor_id, metadata
  ) VALUES (
    v_order.id, 'p2p.bank_credit.reconciled', v_order.status, 'completed',
    auth.uid(), jsonb_build_object(
      'payment_intent_id', v_intent.id,
      'bank_credit_reference', btrim(p_bank_credit_reference),
      'evidence_reference', btrim(p_evidence_reference),
      'credited_amount', p_credited_amount,
      'credited_at', p_credited_at,
      'reviewer_note', nullif(btrim(p_reviewer_note), '')
    )
  );

  INSERT INTO public.p2p_audit_logs (beneficiary_id, actor_id, action, metadata)
  VALUES (
    v_order.beneficiary_id, auth.uid(), 'p2p.bank_credit.reconciled',
    jsonb_build_object(
      'p2p_order_id', v_order.id,
      'payment_intent_id', v_intent.id,
      'bank_credit_reference', btrim(p_bank_credit_reference),
      'evidence_reference', btrim(p_evidence_reference),
      'credited_amount', p_credited_amount,
      'credited_at', p_credited_at
    )
  );

  RETURN v_order.id;
END;
$function$;

REVOKE ALL ON FUNCTION public.enforce_p2p_manual_bank_order() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enforce_p2p_bank_payment_intent() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enforce_p2p_beneficiary_compliance_gate() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.enforce_p2p_application_compliance_gate() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.is_p2p_manual_bank_enabled() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_configure_p2p_manual_bank(boolean, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_set_p2p_verification_level(uuid, smallint, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_list_p2p_manual_bank_status() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_review_p2p_beneficiary_application_with_level(uuid, text, smallint, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_p2p_beneficiary_bank_account(text, text, text, numeric) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_list_pending_p2p_bank_accounts() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_verify_p2p_bank_account(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_p2p_order_payment_instructions(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_reconcile_complete_p2p_order(uuid, text, numeric, timestamptz, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_add_p2p_beneficiary_account(uuid, text, text, text, text, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_review_p2p_beneficiary_application(uuid, text, text, numeric, numeric, numeric, integer) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.submit_p2p_beneficiary_bank_account(text, text, text, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_pending_p2p_bank_accounts() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_verify_p2p_bank_account(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_p2p_order_payment_instructions(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_reconcile_complete_p2p_order(uuid, text, numeric, timestamptz, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_p2p_manual_bank_enabled() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_configure_p2p_manual_bank(boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_p2p_verification_level(uuid, smallint, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_p2p_manual_bank_status() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_review_p2p_beneficiary_application_with_level(uuid, text, smallint, text, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
