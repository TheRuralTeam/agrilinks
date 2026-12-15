-- Forward reconciliation of P2P contracts missing from the hosted migration ledger.
-- Restores manual-bank administration, fund provenance, payment proof, beneficiary receipt,
-- reconciliation queue and nomination consent without enabling P2P payments.
-- The existing financial_receipt_archives table and archive RPCs are intentionally preserved:
-- production uses created_by/can_access_financial_receipt, not the historical owner_id schema.
-- The history functions below are the proof-aware versions and require p2p_fund_traces.
BEGIN;

-- The final destination-match RPC adds a legal-name output column. Drop the
-- already-installed later signature before replaying the earlier base definition.
DROP FUNCTION IF EXISTS public.get_p2p_order_payment_instructions(uuid);

-- Source: supabase/migrations/20261201120000_p2p_manual_bank_transfer_controls.sql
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


-- Source: supabase/migrations/20261201221800_p2p_fund_origin_trace.sql
CREATE TABLE IF NOT EXISTS public.p2p_fund_traces (
  p2p_order_id uuid PRIMARY KEY
    REFERENCES public.p2p_orders(id) ON DELETE RESTRICT,
  payment_intent_id uuid NOT NULL UNIQUE
    REFERENCES public.payment_intents(id) ON DELETE RESTRICT,
  buyer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  beneficiary_id uuid NOT NULL
    REFERENCES public.p2p_beneficiaries(id) ON DELETE RESTRICT,
  beneficiary_account_id uuid NOT NULL
    REFERENCES public.p2p_beneficiary_accounts(id) ON DELETE RESTRICT,
  source_bank_name text,
  source_account_last4 text,
  source_holder_declared text,
  source_transfer_reference text NOT NULL,
  source_transfer_at timestamptz,
  source_verification_status text NOT NULL
    CHECK (source_verification_status IN ('declared', 'unknown')),
  destination_account_identifier_snapshot text NOT NULL,
  destination_account_last4_snapshot text NOT NULL,
  destination_holder_snapshot text NOT NULL,
  destination_currency text NOT NULL,
  destination_account_verified_at timestamptz,
  credit_verification_status text NOT NULL DEFAULT 'pending'
    CHECK (credit_verification_status IN ('pending', 'confirmed', 'unknown')),
  bank_credit_reference text,
  bank_evidence_reference text,
  credited_amount numeric(15, 2),
  credited_at timestamptz,
  reconciled_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  reconciled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (source_bank_name IS NULL OR length(btrim(source_bank_name)) BETWEEN 1 AND 100),
  CHECK (source_account_last4 IS NULL OR source_account_last4 ~ '^[A-Za-z0-9]{4}$'),
  CHECK (source_holder_declared IS NULL OR length(btrim(source_holder_declared)) BETWEEN 1 AND 160),
  CHECK (
    (source_verification_status = 'declared'
      AND source_bank_name IS NOT NULL
      AND source_account_last4 IS NOT NULL
      AND source_holder_declared IS NOT NULL
      AND source_transfer_at IS NOT NULL)
    OR source_verification_status = 'unknown'
  ),
  CHECK (credited_amount IS NULL OR credited_amount > 0),
  CHECK (
    credit_verification_status <> 'confirmed'
    OR (
      bank_credit_reference IS NOT NULL
      AND bank_evidence_reference IS NOT NULL
      AND credited_amount IS NOT NULL
      AND credited_at IS NOT NULL
      AND reconciled_by IS NOT NULL
      AND reconciled_at IS NOT NULL
    )
  )
);

ALTER TABLE public.p2p_fund_traces ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.p2p_fund_traces FROM PUBLIC, anon, authenticated;

CREATE UNIQUE INDEX IF NOT EXISTS ux_p2p_fund_trace_bank_credit_per_account
  ON public.p2p_fund_traces (beneficiary_account_id, bank_credit_reference)
  WHERE bank_credit_reference IS NOT NULL;

INSERT INTO public.p2p_fund_traces (
  p2p_order_id, payment_intent_id, buyer_id, beneficiary_id,
  beneficiary_account_id, source_transfer_reference,
  source_verification_status, destination_account_identifier_snapshot,
  destination_account_last4_snapshot, destination_holder_snapshot,
  destination_currency, destination_account_verified_at,
  credit_verification_status, bank_credit_reference,
  bank_evidence_reference, credited_amount, credited_at,
  reconciled_by, reconciled_at
)
SELECT order_row.id, order_row.payment_intent_id, order_row.buyer_id,
  order_row.beneficiary_id, account.id, order_row.transfer_reference,
  'unknown', account.account_identifier,
  right(regexp_replace(account.account_identifier, '[^A-Za-z0-9]', '', 'g'), 4),
  account.account_holder, account.currency, account.verified_at,
  CASE
    WHEN order_row.bank_credit_reference IS NOT NULL
      AND order_row.bank_evidence_reference IS NOT NULL
      AND order_row.bank_credited_amount IS NOT NULL
      AND order_row.bank_credited_at IS NOT NULL
      AND order_row.bank_reconciled_by IS NOT NULL
      AND order_row.bank_reconciled_at IS NOT NULL
    THEN 'confirmed'
    WHEN order_row.status = 'completed' THEN 'unknown'
    ELSE 'pending'
  END,
  order_row.bank_credit_reference, order_row.bank_evidence_reference,
  order_row.bank_credited_amount, order_row.bank_credited_at,
  order_row.bank_reconciled_by, order_row.bank_reconciled_at
FROM public.p2p_orders AS order_row
JOIN public.p2p_beneficiary_accounts AS account
  ON account.id = order_row.beneficiary_account_id
  AND account.beneficiary_id = order_row.beneficiary_id
WHERE order_row.payment_intent_id IS NOT NULL
  AND order_row.beneficiary_id IS NOT NULL
  AND order_row.beneficiary_account_id IS NOT NULL
  AND order_row.transfer_reference IS NOT NULL
  AND order_row.status IN (
    'payment_submitted', 'payment_detected', 'under_review',
    'completed', 'disputed'
  )
ON CONFLICT (p2p_order_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.prevent_p2p_verified_bank_account_identity_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF OLD.verified_at IS NOT NULL AND (
    NEW.beneficiary_id IS DISTINCT FROM OLD.beneficiary_id
    OR NEW.channel IS DISTINCT FROM OLD.channel
    OR NEW.account_identifier IS DISTINCT FROM OLD.account_identifier
    OR NEW.account_holder IS DISTINCT FROM OLD.account_holder
    OR NEW.currency IS DISTINCT FROM OLD.currency
    OR NEW.verified_at IS DISTINCT FROM OLD.verified_at
    OR NEW.verified_by IS DISTINCT FROM OLD.verified_by
  ) THEN
    RAISE EXCEPTION 'VERIFIED_P2P_BANK_ACCOUNT_IDENTITY_IMMUTABLE';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.prevent_p2p_verified_bank_account_identity_change()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_prevent_p2p_verified_bank_account_identity_change
  ON public.p2p_beneficiary_accounts;
CREATE TRIGGER trg_prevent_p2p_verified_bank_account_identity_change
  BEFORE UPDATE ON public.p2p_beneficiary_accounts
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_p2p_verified_bank_account_identity_change();

CREATE OR REPLACE FUNCTION public.submit_p2p_payment_trace(
  p_p2p_order_id uuid,
  p_transfer_reference text,
  p_source_bank_name text,
  p_source_account_last4 text,
  p_source_holder_declared text,
  p_source_transfer_at timestamptz,
  p_note text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_order public.p2p_orders%rowtype;
  v_account public.p2p_beneficiary_accounts%rowtype;
  v_intent public.payment_intents%rowtype;
  v_trace_id uuid;
  v_updated integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF nullif(btrim(p_transfer_reference), '') IS NULL
    OR length(btrim(p_transfer_reference)) > 160
    OR nullif(btrim(p_source_bank_name), '') IS NULL
    OR length(btrim(p_source_bank_name)) > 100
    OR p_source_account_last4 IS NULL
    OR p_source_account_last4 !~ '^[A-Za-z0-9]{4}$'
    OR nullif(btrim(p_source_holder_declared), '') IS NULL
    OR length(btrim(p_source_holder_declared)) > 160
    OR p_source_transfer_at IS NULL
    OR p_source_transfer_at > now() + interval '5 minutes'
    OR (p_note IS NOT NULL AND length(p_note) > 500) THEN
    RAISE EXCEPTION 'P2P_SOURCE_TRACE_DATA_REQUIRED';
  END IF;

  SELECT * INTO v_order
  FROM public.p2p_orders AS order_row
  WHERE order_row.id = p_p2p_order_id
    AND order_row.buyer_id = auth.uid()
    AND order_row.status = 'payment_pending'
    AND order_row.payment_channel = 'bank_transfer'
    AND order_row.currency = 'AOA'
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'P2P_ORDER_NOT_READY_FOR_TRANSFER_REPORT'; END IF;
  IF v_order.expires_at <= now() THEN RAISE EXCEPTION 'P2P_ORDER_EXPIRED'; END IF;
  IF p_source_transfer_at < v_order.created_at THEN
    RAISE EXCEPTION 'P2P_SOURCE_TRANSFER_DATE_MISMATCH';
  END IF;
  IF v_order.beneficiary_id IS NULL
    OR v_order.beneficiary_account_id IS NULL
    OR v_order.payment_intent_id IS NULL THEN
    RAISE EXCEPTION 'P2P_DESTINATION_NOT_ASSIGNED';
  END IF;

  SELECT * INTO v_account
  FROM public.p2p_beneficiary_accounts AS account
  WHERE account.id = v_order.beneficiary_account_id
    AND account.beneficiary_id = v_order.beneficiary_id
    AND account.channel = 'bank_transfer'
    AND account.currency = 'AOA'
    AND account.active IS TRUE
    AND account.verified_at IS NOT NULL
  FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'P2P_DESTINATION_NOT_VERIFIED'; END IF;

  SELECT * INTO v_intent
  FROM public.payment_intents AS intent
  WHERE intent.id = v_order.payment_intent_id
    AND intent.user_id = auth.uid()
    AND intent.pre_order_id = v_order.pre_order_id
    AND intent.purpose = 'p2p_payment'
    AND intent.amount = v_order.amount
    AND intent.currency = v_order.currency
    AND intent.status = 'created'
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'P2P_PAYMENT_INTENT_NOT_READY'; END IF;

  INSERT INTO public.p2p_fund_traces (
    p2p_order_id, payment_intent_id, buyer_id, beneficiary_id,
    beneficiary_account_id, source_bank_name, source_account_last4,
    source_holder_declared, source_transfer_reference, source_transfer_at,
    source_verification_status, destination_account_identifier_snapshot,
    destination_account_last4_snapshot, destination_holder_snapshot,
    destination_currency, destination_account_verified_at
  ) VALUES (
    v_order.id, v_intent.id, v_order.buyer_id, v_order.beneficiary_id,
    v_account.id, btrim(p_source_bank_name), upper(btrim(p_source_account_last4)),
    btrim(p_source_holder_declared), btrim(p_transfer_reference),
    p_source_transfer_at, 'declared', v_account.account_identifier,
    right(regexp_replace(v_account.account_identifier, '[^A-Za-z0-9]', '', 'g'), 4),
    v_account.account_holder, v_account.currency, v_account.verified_at
  )
  RETURNING p2p_order_id INTO v_trace_id;

  UPDATE public.payment_intents
  SET status = 'processing',
    provider_reference = btrim(p_transfer_reference),
    provider_payload = coalesce(provider_payload, '{}'::jsonb)
      || jsonb_build_object('transfer_reference_submitted', true),
    updated_at = now()
  WHERE id = v_intent.id AND status = 'created';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN RAISE EXCEPTION 'P2P_PAYMENT_INTENT_UPDATE_FAILED'; END IF;

  UPDATE public.payment_attempts
  SET status = 'processing', provider_reference = btrim(p_transfer_reference),
    updated_at = now()
  WHERE payment_intent_id = v_intent.id AND attempt_number = 1
    AND status = 'created';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN RAISE EXCEPTION 'P2P_PAYMENT_ATTEMPT_UPDATE_FAILED'; END IF;

  UPDATE public.p2p_orders
  SET status = 'payment_submitted',
    transfer_reference = btrim(p_transfer_reference),
    payer_note = nullif(btrim(p_note), ''),
    submitted_at = now(), updated_at = now()
  WHERE id = v_order.id AND status = 'payment_pending';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN RAISE EXCEPTION 'P2P_ORDER_UPDATE_FAILED'; END IF;

  INSERT INTO public.p2p_transaction_events (
    p2p_order_id, event_type, from_status, to_status, actor_id, metadata
  ) VALUES (
    v_order.id, 'p2p.payment.source_trace_submitted',
    'payment_pending', 'payment_submitted', auth.uid(),
    jsonb_build_object(
      'trace_id', v_trace_id,
      'source_verification_status', 'declared',
      'destination_account_id', v_account.id
    )
  );
  INSERT INTO public.p2p_audit_logs (beneficiary_id, actor_id, action, metadata)
  VALUES (
    v_order.beneficiary_id, auth.uid(), 'p2p.fund_trace.submitted',
    jsonb_build_object('p2p_order_id', v_order.id, 'trace_id', v_trace_id)
  );

  RETURN v_order.id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.submit_p2p_payment_proof(
  p_p2p_order_id uuid,
  p_transfer_reference text,
  p_note text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  RAISE EXCEPTION 'P2P_SOURCE_TRACE_REQUIRED_USE_submit_p2p_payment_trace';
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_p2p_fund_trace(p_p2p_order_id uuid)
RETURNS TABLE (
  p2p_order_id uuid,
  payment_intent_id uuid,
  buyer_id uuid,
  beneficiary_id uuid,
  beneficiary_account_id uuid,
  source_bank_name text,
  source_account_last4 text,
  source_holder_declared text,
  source_transfer_reference text,
  source_transfer_at timestamptz,
  source_verification_status text,
  destination_account_identifier text,
  destination_account_last4 text,
  destination_holder text,
  destination_currency text,
  destination_account_verified_at timestamptz,
  credit_verification_status text,
  bank_credit_reference text,
  bank_evidence_reference text,
  credited_amount numeric,
  credited_at timestamptz,
  reconciled_by uuid,
  reconciled_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_can_review boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  v_can_review := coalesce(public.is_root_admin(auth.uid()), false)
    OR coalesce(
      public.has_admin_permission(auth.uid(), 'manage_payments'::public.admin_permission),
      false
    );
  IF NOT v_can_review AND NOT EXISTS (
    SELECT 1
    FROM public.p2p_fund_traces AS trace
    WHERE trace.p2p_order_id = p_p2p_order_id
      AND (
        trace.buyer_id = auth.uid()
        OR EXISTS (
          SELECT 1 FROM public.p2p_beneficiaries AS beneficiary
          WHERE beneficiary.id = trace.beneficiary_id
            AND beneficiary.user_id = auth.uid()
        )
      )
  ) THEN
    RAISE EXCEPTION 'P2P_FUND_TRACE_FORBIDDEN';
  END IF;

  RETURN QUERY
  SELECT trace.p2p_order_id, trace.payment_intent_id, trace.buyer_id,
    trace.beneficiary_id, trace.beneficiary_account_id, trace.source_bank_name,
    trace.source_account_last4, trace.source_holder_declared,
    trace.source_transfer_reference, trace.source_transfer_at,
    trace.source_verification_status,
    trace.destination_account_identifier_snapshot,
    trace.destination_account_last4_snapshot, trace.destination_holder_snapshot,
    trace.destination_currency, trace.destination_account_verified_at,
    trace.credit_verification_status, trace.bank_credit_reference,
    CASE WHEN v_can_review THEN trace.bank_evidence_reference ELSE NULL END,
    trace.credited_amount, trace.credited_at,
    CASE WHEN v_can_review THEN trace.reconciled_by ELSE NULL END,
    trace.reconciled_at
  FROM public.p2p_fund_traces AS trace
  WHERE trace.p2p_order_id = p_p2p_order_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sync_p2p_fund_trace_reconciliation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_updated integer;
BEGIN
  IF NEW.bank_credit_reference IS NULL
    AND NEW.bank_evidence_reference IS NULL
    AND NEW.bank_credited_amount IS NULL
    AND NEW.bank_credited_at IS NULL
    AND NEW.bank_reconciled_by IS NULL
    AND NEW.bank_reconciled_at IS NULL THEN
    RETURN NULL;
  END IF;
  IF auth.uid() IS NULL OR NOT (
    public.is_root_admin(auth.uid())
    OR public.has_admin_permission(auth.uid(), 'manage_payments'::public.admin_permission)
  ) THEN
    RAISE EXCEPTION 'PAYMENT_ADMIN_REQUIRED';
  END IF;
  IF NEW.bank_reconciled_by IS DISTINCT FROM auth.uid()
    OR nullif(btrim(NEW.bank_credit_reference), '') IS NULL
    OR nullif(btrim(NEW.bank_evidence_reference), '') IS NULL
    OR NEW.bank_credited_amount IS DISTINCT FROM NEW.amount
    OR NEW.bank_credited_at IS NULL
    OR NEW.bank_credited_at < NEW.created_at
    OR NEW.bank_credited_at > now() + interval '5 minutes'
    OR NEW.bank_reconciled_at IS NULL THEN
    RAISE EXCEPTION 'P2P_BANK_TRACE_RECONCILIATION_INVALID';
  END IF;

  UPDATE public.p2p_fund_traces AS trace
  SET credit_verification_status = 'confirmed',
    bank_credit_reference = NEW.bank_credit_reference,
    bank_evidence_reference = NEW.bank_evidence_reference,
    credited_amount = NEW.bank_credited_amount,
    credited_at = NEW.bank_credited_at,
    reconciled_by = NEW.bank_reconciled_by,
    reconciled_at = NEW.bank_reconciled_at
  WHERE trace.p2p_order_id = NEW.id
    AND trace.credit_verification_status = 'pending'
    AND trace.beneficiary_account_id = NEW.beneficiary_account_id;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN RAISE EXCEPTION 'P2P_FUND_TRACE_NOT_PENDING'; END IF;
  RETURN NULL;
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_p2p_payment_trace(uuid, text, text, text, text, timestamptz, text)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_p2p_payment_proof(uuid, text, text)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_p2p_fund_trace(uuid)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sync_p2p_fund_trace_reconciliation()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_p2p_payment_trace(uuid, text, text, text, text, timestamptz, text)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_p2p_fund_trace(uuid)
  TO authenticated;

DROP TRIGGER IF EXISTS trg_sync_p2p_fund_trace_reconciliation
  ON public.p2p_orders;
CREATE TRIGGER trg_sync_p2p_fund_trace_reconciliation
  AFTER UPDATE OF bank_credit_reference, bank_evidence_reference,
    bank_credited_amount, bank_credited_at, bank_reconciled_by,
    bank_reconciled_at
  ON public.p2p_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_p2p_fund_trace_reconciliation();


-- Source: supabase/migrations/20261201224000_lock_p2p_until_custody_provider.sql

-- Manual P2P cannot represent safeguarded or bank-confirmed funds.
ALTER TABLE public.p2p_manual_bank_configuration
  DROP CONSTRAINT IF EXISTS p2p_manual_bank_live_gate_closed_check,
  ADD CONSTRAINT p2p_manual_bank_live_gate_closed_check
    CHECK (enabled IS FALSE);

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
  IF p_enabled IS TRUE THEN
    RAISE EXCEPTION 'P2P_LIVE_GATE_LOCKED_CUSTODY_PROVIDER_REQUIRED';
  END IF;
  IF p_compliance_policy_reference IS NOT NULL
    AND length(btrim(p_compliance_policy_reference)) > 255 THEN
    RAISE EXCEPTION 'COMPLIANCE_POLICY_REFERENCE_TOO_LONG';
  END IF;

  INSERT INTO public.p2p_manual_bank_configuration (
    singleton, enabled, compliance_policy_reference, updated_by, updated_at
  ) VALUES (
    true, false, nullif(btrim(p_compliance_policy_reference), ''),
    auth.uid(), now()
  )
  ON CONFLICT (singleton) DO UPDATE
  SET enabled = false,
    compliance_policy_reference = EXCLUDED.compliance_policy_reference,
    updated_by = EXCLUDED.updated_by,
    updated_at = EXCLUDED.updated_at;
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_configure_p2p_manual_bank(boolean, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_configure_p2p_manual_bank(boolean, text)
  TO authenticated;


-- Source: supabase/migrations/20261201230500_p2p_destination_match_and_reporting.sql

ALTER TABLE public.p2p_orders
  ADD COLUMN IF NOT EXISTS destination_match_confirmed_by uuid
    REFERENCES auth.users(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS destination_match_confirmed_at timestamptz;

ALTER TABLE public.p2p_orders
  DROP CONSTRAINT IF EXISTS p2p_orders_destination_match_confirmation_check,
  ADD CONSTRAINT p2p_orders_destination_match_confirmation_check
    CHECK (
      (destination_match_confirmed_by IS NULL AND destination_match_confirmed_at IS NULL)
      OR (destination_match_confirmed_by = buyer_id AND destination_match_confirmed_at IS NOT NULL)
    );

REVOKE UPDATE ON TABLE public.p2p_orders FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.confirm_p2p_destination_match(p_p2p_order_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_order public.p2p_orders%rowtype;
  v_legal_name text;
  v_account_holder text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  SELECT * INTO v_order
  FROM public.p2p_orders AS order_row
  WHERE order_row.id = p_p2p_order_id
    AND order_row.buyer_id = auth.uid()
    AND order_row.status = 'payment_pending'
    AND order_row.payment_channel = 'bank_transfer'
    AND order_row.currency = 'AOA'
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'P2P_ORDER_NOT_READY_FOR_DESTINATION_CONFIRMATION'; END IF;
  IF v_order.expires_at <= now() THEN RAISE EXCEPTION 'P2P_ORDER_EXPIRED'; END IF;

  SELECT application.legal_name, account.account_holder
  INTO v_legal_name, v_account_holder
  FROM public.p2p_beneficiary_accounts AS account
  JOIN public.p2p_beneficiaries AS beneficiary
    ON beneficiary.id = account.beneficiary_id
  JOIN public.p2p_beneficiary_applications AS application
    ON application.id = beneficiary.application_id
  WHERE account.id = v_order.beneficiary_account_id
    AND account.beneficiary_id = v_order.beneficiary_id
    AND account.channel = 'bank_transfer'
    AND account.currency = 'AOA'
    AND account.active IS TRUE
    AND account.verified_at IS NOT NULL
    AND beneficiary.status = 'active'
  FOR SHARE OF account;

  IF NOT FOUND THEN RAISE EXCEPTION 'P2P_DESTINATION_NOT_VERIFIED'; END IF;
  IF v_legal_name IS NULL
    OR lower(btrim(v_legal_name)) IS DISTINCT FROM lower(btrim(v_account_holder)) THEN
    RAISE EXCEPTION 'P2P_DESTINATION_NAME_MISMATCH';
  END IF;

  IF v_order.destination_match_confirmed_by = auth.uid()
    AND v_order.destination_match_confirmed_at IS NOT NULL THEN
    RETURN true;
  END IF;

  UPDATE public.p2p_orders
  SET destination_match_confirmed_by = auth.uid(),
    destination_match_confirmed_at = now(),
    updated_at = now()
  WHERE id = v_order.id;

  INSERT INTO public.p2p_transaction_events (
    p2p_order_id, event_type, from_status, to_status, actor_id, metadata
  ) VALUES (
    v_order.id, 'p2p.destination.match_confirmed',
    'payment_pending', 'payment_pending', auth.uid(),
    jsonb_build_object(
      'beneficiary_account_id', v_order.beneficiary_account_id,
      'verified_name_match', true
    )
  );
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.enforce_p2p_destination_match_confirmation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF OLD.status = 'payment_pending' AND NEW.status = 'payment_submitted'
    AND (
      NEW.destination_match_confirmed_by IS DISTINCT FROM NEW.buyer_id
      OR NEW.destination_match_confirmed_at IS NULL
    ) THEN
    RAISE EXCEPTION 'P2P_DESTINATION_MATCH_CONFIRMATION_REQUIRED';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.enforce_p2p_destination_match_confirmation()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_enforce_p2p_destination_match_confirmation
  ON public.p2p_orders;
CREATE TRIGGER trg_enforce_p2p_destination_match_confirmation
  BEFORE UPDATE OF status ON public.p2p_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_p2p_destination_match_confirmation();

DROP FUNCTION public.get_p2p_order_payment_instructions(uuid);
CREATE FUNCTION public.get_p2p_order_payment_instructions(p_p2p_order_id uuid)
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
    SELECT 1
    FROM public.p2p_orders AS order_row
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
    AND account.active IS TRUE
    AND account.verified_at IS NOT NULL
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

CREATE OR REPLACE FUNCTION public.open_p2p_dispute(
  p_p2p_order_id uuid,
  p_reason text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_order public.p2p_orders%rowtype;
  v_dispute_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF nullif(btrim(p_reason), '') IS NULL OR length(btrim(p_reason)) > 500 THEN
    RAISE EXCEPTION 'DISPUTE_REASON_REQUIRED_OR_TOO_LONG';
  END IF;

  SELECT * INTO v_order
  FROM public.p2p_orders AS order_row
  WHERE order_row.id = p_p2p_order_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'P2P_ORDER_NOT_FOUND'; END IF;
  IF v_order.buyer_id IS DISTINCT FROM auth.uid()
    AND NOT EXISTS (
      SELECT 1
      FROM public.p2p_beneficiaries AS beneficiary
      WHERE beneficiary.id = v_order.beneficiary_id
        AND beneficiary.user_id = auth.uid()
    ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF v_order.status NOT IN (
    'payment_pending', 'payment_submitted', 'payment_detected',
    'under_review', 'completed'
  ) THEN
    RAISE EXCEPTION 'INVALID_P2P_STATUS';
  END IF;

  INSERT INTO public.p2p_disputes (p2p_order_id, opened_by, reason)
  VALUES (v_order.id, auth.uid(), btrim(p_reason))
  RETURNING id INTO v_dispute_id;

  UPDATE public.p2p_orders
  SET status = 'disputed', updated_at = now()
  WHERE id = v_order.id;

  INSERT INTO public.p2p_transaction_events (
    p2p_order_id, event_type, from_status, to_status, actor_id, metadata
  ) VALUES (
    v_order.id, 'p2p.dispute.opened', v_order.status, 'disputed',
    auth.uid(), jsonb_build_object('dispute_id', v_dispute_id)
  );
  RETURN v_dispute_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.confirm_p2p_destination_match(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_p2p_destination_match(uuid)
  TO authenticated;
REVOKE ALL ON FUNCTION public.get_p2p_order_payment_instructions(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_p2p_order_payment_instructions(uuid)
  TO authenticated;
REVOKE ALL ON FUNCTION public.open_p2p_dispute(uuid, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.open_p2p_dispute(uuid, text)
  TO authenticated;


-- Source: supabase/migrations/20261202140600_p2p_payment_proof_and_beneficiary_receipt.sql

alter table public.p2p_orders
  add column if not exists buyer_payment_proof_path text,
  add column if not exists buyer_payment_proof_uploaded_at timestamptz,
  add column if not exists beneficiary_receipt_confirmed_by uuid
    references auth.users(id) on delete restrict,
  add column if not exists beneficiary_receipt_confirmed_at timestamptz;

alter table public.p2p_orders
  drop constraint if exists p2p_orders_buyer_payment_proof_path_check,
  add constraint p2p_orders_buyer_payment_proof_path_check
    check (
      (buyer_payment_proof_path is null and buyer_payment_proof_uploaded_at is null)
      or (
        buyer_payment_proof_path like id::text || '/' || buyer_id::text || '/%'
        and buyer_payment_proof_uploaded_at is not null
      )
    ),
  drop constraint if exists p2p_orders_beneficiary_receipt_confirmation_check,
  add constraint p2p_orders_beneficiary_receipt_confirmation_check
    check (
      (beneficiary_receipt_confirmed_by is null and beneficiary_receipt_confirmed_at is null)
      or (beneficiary_receipt_confirmed_by is not null and beneficiary_receipt_confirmed_at is not null)
    );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'p2p-payment-proofs',
  'p2p-payment-proofs',
  false,
  10485760,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']::text[]
)
on conflict (id) do update
set public = false,
    file_size_limit = 10485760,
    allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']::text[];

drop policy if exists "P2P buyers upload payment proofs" on storage.objects;
create policy "P2P buyers upload payment proofs"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'p2p-payment-proofs'
  and (storage.foldername(name))[2] = auth.uid()::text
  and lower(coalesce(metadata->>'mimetype', '')) in (
    'application/pdf', 'image/jpeg', 'image/png', 'image/webp'
  )
  and exists (
    select 1
    from public.p2p_orders order_row
    where order_row.id::text = (storage.foldername(name))[1]
      and order_row.buyer_id = auth.uid()
      and order_row.status = 'payment_pending'
      and order_row.buyer_payment_proof_path is null
      and order_row.expires_at > now()
  )
);

drop policy if exists "P2P participants read submitted payment proofs" on storage.objects;
create policy "P2P participants read submitted payment proofs"
on storage.objects for select to authenticated
using (
  bucket_id = 'p2p-payment-proofs'
  and exists (
    select 1
    from public.p2p_orders order_row
    where order_row.id::text = (storage.foldername(name))[1]
      and order_row.buyer_payment_proof_path = storage.objects.name
      and (
        order_row.buyer_id = auth.uid()
        or exists (
          select 1
          from public.p2p_beneficiaries beneficiary
          where beneficiary.id = order_row.beneficiary_id
            and beneficiary.user_id = auth.uid()
        )
        or public.is_root_admin(auth.uid())
        or public.has_admin_permission(auth.uid(), 'manage_payments'::public.admin_permission)
      )
  )
);

drop policy if exists "P2P buyers remove unsubmitted payment proofs" on storage.objects;
create policy "P2P buyers remove unsubmitted payment proofs"
on storage.objects for delete to authenticated
using (
  bucket_id = 'p2p-payment-proofs'
  and (storage.foldername(name))[2] = auth.uid()::text
  and exists (
    select 1
    from public.p2p_orders order_row
    where order_row.id::text = (storage.foldername(name))[1]
      and order_row.buyer_id = auth.uid()
      and order_row.status = 'payment_pending'
      and order_row.buyer_payment_proof_path is null
  )
);

create or replace function public.submit_p2p_payment_trace_with_proof(
  p_p2p_order_id uuid,
  p_transfer_reference text,
  p_source_bank_name text,
  p_source_account_last4 text,
  p_source_holder_declared text,
  p_source_transfer_at timestamptz,
  p_proof_path text,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order public.p2p_orders%rowtype;
  v_account public.p2p_beneficiary_accounts%rowtype;
  v_intent public.payment_intents%rowtype;
  v_trace_id uuid;
  v_updated integer;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if nullif(btrim(p_transfer_reference), '') is null
    or length(btrim(p_transfer_reference)) > 160
    or nullif(btrim(p_source_bank_name), '') is null
    or length(btrim(p_source_bank_name)) > 100
    or p_source_account_last4 is null
    or p_source_account_last4 !~ '^[A-Za-z0-9]{4}$'
    or nullif(btrim(p_source_holder_declared), '') is null
    or length(btrim(p_source_holder_declared)) > 160
    or p_source_transfer_at is null
    or p_source_transfer_at > now() + interval '5 minutes'
    or nullif(btrim(p_proof_path), '') is null
    or (p_note is not null and length(p_note) > 500) then
    raise exception 'P2P_SOURCE_TRACE_AND_PAYMENT_PROOF_REQUIRED';
  end if;

  select * into v_order
  from public.p2p_orders order_row
  where order_row.id = p_p2p_order_id
    and order_row.buyer_id = auth.uid()
    and order_row.status = 'payment_pending'
    and order_row.payment_channel = 'bank_transfer'
    and order_row.currency = 'AOA'
  for update;
  if not found then raise exception 'P2P_ORDER_NOT_READY_FOR_TRANSFER_REPORT'; end if;
  if v_order.expires_at <= now() then raise exception 'P2P_ORDER_EXPIRED'; end if;
  if p_source_transfer_at < v_order.created_at then
    raise exception 'P2P_SOURCE_TRANSFER_DATE_MISMATCH';
  end if;
  if v_order.beneficiary_id is null
    or v_order.beneficiary_account_id is null
    or v_order.payment_intent_id is null then
    raise exception 'P2P_DESTINATION_NOT_ASSIGNED';
  end if;
  if v_order.destination_match_confirmed_by is distinct from auth.uid()
    or v_order.destination_match_confirmed_at is null then
    raise exception 'P2P_DESTINATION_MATCH_CONFIRMATION_REQUIRED';
  end if;
  if p_proof_path !~ (
    '^' || v_order.id::text || '/' || auth.uid()::text || '/[^/]+\.(pdf|jpg|jpeg|png|webp)$'
  ) then
    raise exception 'P2P_PAYMENT_PROOF_PATH_INVALID';
  end if;
  if not exists (
    select 1
    from storage.objects object_row
    where object_row.bucket_id = 'p2p-payment-proofs'
      and object_row.name = p_proof_path
      and lower(coalesce(object_row.metadata->>'mimetype', '')) in (
        'application/pdf', 'image/jpeg', 'image/png', 'image/webp'
      )
  ) then
    raise exception 'P2P_PAYMENT_PROOF_UPLOAD_REQUIRED';
  end if;

  select * into v_account
  from public.p2p_beneficiary_accounts account
  where account.id = v_order.beneficiary_account_id
    and account.beneficiary_id = v_order.beneficiary_id
    and account.channel = 'bank_transfer'
    and account.currency = 'AOA'
    and account.active is true
    and account.verified_at is not null
  for share;
  if not found then raise exception 'P2P_DESTINATION_NOT_VERIFIED'; end if;

  select * into v_intent
  from public.payment_intents intent
  where intent.id = v_order.payment_intent_id
    and intent.user_id = auth.uid()
    and intent.pre_order_id = v_order.pre_order_id
    and intent.purpose = 'p2p_payment'
    and intent.amount = v_order.amount
    and intent.currency = v_order.currency
    and intent.status = 'created'
  for update;
  if not found then raise exception 'P2P_PAYMENT_INTENT_NOT_READY'; end if;

  insert into public.p2p_fund_traces (
    p2p_order_id, payment_intent_id, buyer_id, beneficiary_id,
    beneficiary_account_id, source_bank_name, source_account_last4,
    source_holder_declared, source_transfer_reference, source_transfer_at,
    source_verification_status, destination_account_identifier_snapshot,
    destination_account_last4_snapshot, destination_holder_snapshot,
    destination_currency, destination_account_verified_at
  ) values (
    v_order.id, v_intent.id, v_order.buyer_id, v_order.beneficiary_id,
    v_account.id, btrim(p_source_bank_name), upper(btrim(p_source_account_last4)),
    btrim(p_source_holder_declared), btrim(p_transfer_reference),
    p_source_transfer_at, 'declared', v_account.account_identifier,
    right(regexp_replace(v_account.account_identifier, '[^A-Za-z0-9]', '', 'g'), 4),
    v_account.account_holder, v_account.currency, v_account.verified_at
  )
  returning p2p_order_id into v_trace_id;

  update public.payment_intents
  set status = 'processing',
    provider_reference = btrim(p_transfer_reference),
    provider_payload = coalesce(provider_payload, '{}'::jsonb)
      || jsonb_build_object('transfer_reference_submitted', true),
    updated_at = now()
  where id = v_intent.id and status = 'created';
  get diagnostics v_updated = row_count;
  if v_updated <> 1 then raise exception 'P2P_PAYMENT_INTENT_UPDATE_FAILED'; end if;

  update public.payment_attempts
  set status = 'processing', provider_reference = btrim(p_transfer_reference),
    updated_at = now()
  where payment_intent_id = v_intent.id and attempt_number = 1
    and status = 'created';
  get diagnostics v_updated = row_count;
  if v_updated <> 1 then raise exception 'P2P_PAYMENT_ATTEMPT_UPDATE_FAILED'; end if;

  update public.p2p_orders
  set status = 'payment_submitted',
    transfer_reference = btrim(p_transfer_reference),
    payer_note = nullif(btrim(p_note), ''),
    buyer_payment_proof_path = p_proof_path,
    buyer_payment_proof_uploaded_at = now(),
    submitted_at = now(),
    updated_at = now()
  where id = v_order.id and status = 'payment_pending';
  get diagnostics v_updated = row_count;
  if v_updated <> 1 then raise exception 'P2P_ORDER_UPDATE_FAILED'; end if;

  insert into public.p2p_transaction_events (
    p2p_order_id, event_type, from_status, to_status, actor_id, metadata
  ) values (
    v_order.id, 'p2p.payment.proof_submitted',
    'payment_pending', 'payment_submitted', auth.uid(),
    jsonb_build_object(
      'trace_id', v_trace_id,
      'proof_path', p_proof_path,
      'source_verification_status', 'declared',
      'destination_account_id', v_account.id
    )
  );
  insert into public.p2p_audit_logs (beneficiary_id, actor_id, action, metadata)
  values (
    v_order.beneficiary_id, auth.uid(), 'p2p.payment.proof_submitted',
    jsonb_build_object('p2p_order_id', v_order.id, 'trace_id', v_trace_id)
  );
  return v_order.id;
end;
$function$;

revoke all on function public.submit_p2p_payment_trace(
  uuid, text, text, text, text, timestamptz, text
) from public, anon, authenticated;
revoke all on function public.submit_p2p_payment_trace_with_proof(
  uuid, text, text, text, text, timestamptz, text, text
) from public, anon;
grant execute on function public.submit_p2p_payment_trace_with_proof(
  uuid, text, text, text, text, timestamptz, text, text
) to authenticated;

create or replace function public.confirm_p2p_payment_received(
  p_p2p_order_id uuid,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_order public.p2p_orders%rowtype;
  v_updated integer;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if p_note is not null and length(p_note) > 500 then
    raise exception 'P2P_RECEIPT_NOTE_TOO_LONG';
  end if;

  select * into v_order
  from public.p2p_orders order_row
  where order_row.id = p_p2p_order_id
    and order_row.status = 'payment_submitted'
    and order_row.buyer_payment_proof_path is not null
    and order_row.buyer_payment_proof_uploaded_at is not null
    and exists (
      select 1 from public.p2p_beneficiaries beneficiary
      where beneficiary.id = order_row.beneficiary_id
        and beneficiary.user_id = auth.uid()
    )
  for update;
  if not found then raise exception 'P2P_ORDER_NOT_READY_FOR_BENEFICIARY_CONFIRMATION'; end if;

  update public.p2p_orders
  set status = 'under_review',
    beneficiary_note = nullif(btrim(p_note), ''),
    beneficiary_receipt_confirmed_by = auth.uid(),
    beneficiary_receipt_confirmed_at = now(),
    updated_at = now()
  where id = v_order.id and status = 'payment_submitted';
  get diagnostics v_updated = row_count;
  if v_updated <> 1 then raise exception 'P2P_BENEFICIARY_CONFIRMATION_FAILED'; end if;

  update public.payment_intents
  set status = 'processing',
    provider_payload = coalesce(provider_payload, '{}'::jsonb)
      || jsonb_build_object('beneficiary_confirmed', true),
    updated_at = now()
  where id = v_order.payment_intent_id
    and user_id = v_order.buyer_id
    and pre_order_id = v_order.pre_order_id
    and purpose = 'p2p_payment'
    and amount = v_order.amount
    and currency = v_order.currency
    and status = 'processing';
  get diagnostics v_updated = row_count;
  if v_updated <> 1 then raise exception 'P2P_PAYMENT_INTENT_NOT_READY'; end if;

  insert into public.p2p_transaction_events (
    p2p_order_id, event_type, from_status, to_status, actor_id, metadata
  ) values (
    v_order.id, 'p2p.payment.beneficiary_receipt_confirmed',
    'payment_submitted', 'under_review', auth.uid(),
    jsonb_build_object(
      'proof_uploaded', true,
      'requires_independent_bank_reconciliation', true,
      'purchase_released', false
    )
  );
  return v_order.id;
end;
$function$;

drop function if exists public.get_my_p2p_operations();
create function public.get_my_p2p_operations()
returns table (
  id uuid,
  buyer_id uuid,
  pre_order_id uuid,
  beneficiary_id uuid,
  beneficiary_account_id uuid,
  amount numeric,
  currency char(3),
  payment_channel text,
  status text,
  transfer_reference text,
  expires_at timestamptz,
  created_at timestamptz,
  actor_role text,
  buyer_payment_proof_path text,
  buyer_payment_proof_uploaded_at timestamptz,
  beneficiary_receipt_confirmed_by uuid,
  beneficiary_receipt_confirmed_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $function$
  select
    order_row.id,
    order_row.buyer_id,
    order_row.pre_order_id,
    order_row.beneficiary_id,
    order_row.beneficiary_account_id,
    order_row.amount,
    order_row.currency,
    order_row.payment_channel,
    order_row.status,
    order_row.transfer_reference,
    order_row.expires_at,
    order_row.created_at,
    case
      when order_row.buyer_id = (select auth.uid()) then 'buyer'
      when exists (
        select 1 from public.p2p_beneficiaries beneficiary
        where beneficiary.id = order_row.beneficiary_id
          and beneficiary.user_id = (select auth.uid())
      ) then 'p2p_beneficiary'
      when exists (
        select 1
        from public.pre_orders pre_order
        join public.products product on product.id = pre_order.product_id
        where pre_order.id = order_row.pre_order_id
          and product.user_id = (select auth.uid())
      ) then 'seller'
      else 'admin'
    end,
    case
      when order_row.buyer_id = (select auth.uid())
        or exists (
          select 1 from public.p2p_beneficiaries beneficiary
          where beneficiary.id = order_row.beneficiary_id
            and beneficiary.user_id = (select auth.uid())
        )
        or public.is_root_admin((select auth.uid()))
        or public.has_admin_permission((select auth.uid()), 'manage_payments'::public.admin_permission)
      then order_row.buyer_payment_proof_path
      else null
    end,
    order_row.buyer_payment_proof_uploaded_at,
    order_row.beneficiary_receipt_confirmed_by,
    order_row.beneficiary_receipt_confirmed_at
  from public.p2p_orders order_row
  where public.p2p_actor_can_view_order(order_row.id, (select auth.uid()))
  order by order_row.created_at desc
  limit 100;
$function$;

revoke all on function public.confirm_p2p_payment_received(uuid, text)
  from public, anon;
grant execute on function public.confirm_p2p_payment_received(uuid, text)
  to authenticated;
revoke all on function public.get_my_p2p_operations() from public, anon;
grant execute on function public.get_my_p2p_operations() to authenticated;
revoke all on function public.confirm_p2p_payment_received(uuid, text)
  from public, anon;
grant execute on function public.confirm_p2p_payment_received(uuid, text)
  to authenticated;


-- Source: supabase/migrations/20261202141800_admin_p2p_reconciliation_queue.sql

create or replace function public.guard_p2p_completion_requires_beneficiary_and_bank_confirmation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if old.status is distinct from 'completed' and new.status = 'completed' then
    if new.buyer_payment_proof_path is null
      or new.buyer_payment_proof_uploaded_at is null
      or new.beneficiary_receipt_confirmed_at is null
      or new.beneficiary_receipt_confirmed_by is null
      or not exists (
        select 1
        from public.p2p_beneficiaries beneficiary
        where beneficiary.id = new.beneficiary_id
          and beneficiary.user_id = new.beneficiary_receipt_confirmed_by
      ) then
      raise exception 'P2P_BENEFICIARY_RECEIPT_CONFIRMATION_REQUIRED'
        using errcode = '23514';
    end if;

    if nullif(btrim(new.bank_credit_reference), '') is null
      or nullif(btrim(new.bank_evidence_reference), '') is null
      or new.bank_credited_amount is distinct from new.amount
      or new.bank_credited_at is null
      or new.bank_credited_at < new.created_at
      or new.bank_reconciled_by is null
      or new.bank_reconciled_at is null then
      raise exception 'P2P_BANK_RECONCILIATION_REQUIRED'
        using errcode = '23514';
    end if;
  end if;
  return new;
end;
$function$;

drop trigger if exists trg_guard_p2p_completion_requires_beneficiary_and_bank_confirmation
  on public.p2p_orders;
create trigger trg_guard_p2p_completion_requires_beneficiary_and_bank_confirmation
before update of status on public.p2p_orders
for each row
execute function public.guard_p2p_completion_requires_beneficiary_and_bank_confirmation();
revoke all on function public.guard_p2p_completion_requires_beneficiary_and_bank_confirmation()
  from public, anon, authenticated;

create or replace function public.guard_pre_order_p2p_payment_release()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.payment_status is distinct from 'paid'
    or old.payment_status is not distinct from new.payment_status then
    return new;
  end if;

  if exists (
    select 1
    from public.payment_intents intent
    where intent.pre_order_id = new.id
      and intent.user_id = new.user_id
      and intent.purpose = 'p2p_payment'
      and intent.status = 'succeeded'
  ) and not exists (
    select 1
    from public.p2p_orders order_row
    where order_row.pre_order_id = new.id
      and order_row.buyer_id = new.user_id
      and order_row.status = 'completed'
      and order_row.buyer_payment_proof_path is not null
      and order_row.buyer_payment_proof_uploaded_at is not null
      and order_row.beneficiary_receipt_confirmed_at is not null
      and order_row.bank_credit_reference is not null
      and order_row.bank_evidence_reference is not null
      and order_row.bank_credited_amount = order_row.amount
      and order_row.bank_credited_at is not null
      and order_row.bank_reconciled_by is not null
      and order_row.bank_reconciled_at is not null
  ) then
    raise exception 'P2P_BANK_RECONCILIATION_REQUIRED'
      using errcode = '23514';
  end if;
  return new;
end;
$function$;

drop trigger if exists trg_guard_pre_order_p2p_payment_release on public.pre_orders;
create trigger trg_guard_pre_order_p2p_payment_release
before update of payment_status on public.pre_orders
for each row
execute function public.guard_pre_order_p2p_payment_release();
revoke all on function public.guard_pre_order_p2p_payment_release()
  from public, anon, authenticated;

create or replace function public.admin_list_p2p_orders_ready_for_reconciliation()
returns table (
  p2p_order_id uuid,
  pre_order_id uuid,
  buyer_id uuid,
  beneficiary_id uuid,
  amount numeric,
  currency text,
  transfer_reference text,
  proof_path text,
  proof_uploaded_at timestamptz,
  beneficiary_confirmed_at timestamptz,
  beneficiary_note text,
  account_holder text,
  account_identifier text,
  source_bank_name text,
  source_account_last4 text,
  source_holder_declared text,
  source_transfer_at timestamptz,
  submitted_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or not (
    public.is_root_admin(auth.uid())
    or public.has_admin_permission(auth.uid(), 'manage_payments'::public.admin_permission)
  ) then
    raise exception 'PAYMENT_ADMIN_REQUIRED';
  end if;

  return query
  select order_row.id,
    order_row.pre_order_id,
    order_row.buyer_id,
    order_row.beneficiary_id,
    order_row.amount,
    order_row.currency::text,
    order_row.transfer_reference,
    order_row.buyer_payment_proof_path,
    order_row.buyer_payment_proof_uploaded_at,
    order_row.beneficiary_receipt_confirmed_at,
    order_row.beneficiary_note,
    trace.destination_holder_snapshot,
    trace.destination_account_identifier_snapshot,
    trace.source_bank_name,
    trace.source_account_last4,
    trace.source_holder_declared,
    trace.source_transfer_at,
    order_row.submitted_at
  from public.p2p_orders order_row
  join public.p2p_beneficiaries beneficiary
    on beneficiary.id = order_row.beneficiary_id
    and beneficiary.user_id = order_row.beneficiary_receipt_confirmed_by
  join public.p2p_fund_traces trace
    on trace.p2p_order_id = order_row.id
    and trace.payment_intent_id = order_row.payment_intent_id
  where order_row.status = 'under_review'
    and order_row.payment_channel = 'bank_transfer'
    and order_row.currency = 'AOA'
    and order_row.pre_order_id is not null
    and order_row.payment_intent_id is not null
    and order_row.buyer_payment_proof_path is not null
    and order_row.buyer_payment_proof_uploaded_at is not null
    and order_row.beneficiary_receipt_confirmed_at is not null
    and not exists (
      select 1 from public.p2p_disputes dispute
      where dispute.p2p_order_id = order_row.id
        and dispute.resolved_at is null
    )
  order by order_row.beneficiary_receipt_confirmed_at asc;
end;
$function$;

revoke all on function public.admin_list_p2p_orders_ready_for_reconciliation()
  from public, anon;
grant execute on function public.admin_list_p2p_orders_ready_for_reconciliation()
  to authenticated;


-- Source: supabase/migrations/20261202143100_admin_p2p_beneficiary_nominations.sql

alter table public.p2p_beneficiary_applications
  add column if not exists invited_by uuid references auth.users(id) on delete restrict,
  add column if not exists user_consent_at timestamptz;

-- Existing applications remain without recorded consent unless the user
-- explicitly confirms them through submit_p2p_beneficiary_application().
-- Never infer legal/compliance consent from a row creation timestamp.

create or replace function public.enforce_p2p_application_compliance_gate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if tg_op = 'INSERT' then
    if new.invited_by is not null then
      if new.invited_by is distinct from auth.uid()
        or new.user_consent_at is not null
        or not (
          public.is_root_admin(auth.uid())
          or public.has_admin_permission(auth.uid(), 'manage_users'::public.admin_permission)
        ) then
        raise exception 'P2P_APPLICATION_INVITATION_ADMIN_REQUIRED';
      end if;
      return new;
    end if;

    if new.user_id is distinct from auth.uid()
      or new.user_consent_at is null
      or not public.is_p2p_manual_bank_enabled() then
      raise exception 'P2P_COMPLIANCE_POLICY_NOT_ENABLED';
    end if;
    return new;
  end if;

  if new.invited_by is distinct from old.invited_by then
    raise exception 'P2P_APPLICATION_INVITER_IMMUTABLE';
  end if;
  if new.user_consent_at is distinct from old.user_consent_at then
    if old.user_consent_at is not null
      or new.user_consent_at is null
      or new.user_id is distinct from auth.uid()
      or new.invited_by is null then
      raise exception 'P2P_APPLICATION_CONSENT_MUST_BE_RECORDED_BY_USER';
    end if;
  end if;
  return new;
end;
$function$;

drop trigger if exists trg_enforce_p2p_application_compliance_gate
  on public.p2p_beneficiary_applications;
create trigger trg_enforce_p2p_application_compliance_gate
before insert or update of invited_by, user_consent_at
on public.p2p_beneficiary_applications
for each row
execute function public.enforce_p2p_application_compliance_gate();

create or replace function public.enforce_p2p_application_consent_before_approval()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.status = 'approved'
    and old.status is distinct from new.status
    and new.user_consent_at is null then
    raise exception 'P2P_APPLICATION_USER_CONSENT_REQUIRED';
  end if;
  return new;
end;
$function$;

drop trigger if exists trg_enforce_p2p_application_consent_before_approval
  on public.p2p_beneficiary_applications;
create trigger trg_enforce_p2p_application_consent_before_approval
before update of status on public.p2p_beneficiary_applications
for each row
execute function public.enforce_p2p_application_consent_before_approval();

revoke all on function public.enforce_p2p_application_compliance_gate()
  from public, anon, authenticated;
revoke all on function public.enforce_p2p_application_consent_before_approval()
  from public, anon, authenticated;

create or replace function public.admin_create_p2p_beneficiary_application(
  p_user_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_application_id uuid;
  v_legal_name text;
  v_phone text;
begin
  if auth.uid() is null or not (
    public.is_root_admin(auth.uid())
    or public.has_admin_permission(auth.uid(), 'manage_users'::public.admin_permission)
  ) then
    raise exception 'USER_ADMIN_REQUIRED';
  end if;
  if p_user_id is null or p_user_id = auth.uid() then
    raise exception 'INVALID_P2P_CANDIDATE';
  end if;
  if exists (
    select 1 from public.p2p_beneficiaries beneficiary
    where beneficiary.user_id = p_user_id
  ) then
    raise exception 'P2P_BENEFICIARY_ALREADY_EXISTS';
  end if;
  if exists (
    select 1 from public.p2p_beneficiary_applications application
    where application.user_id = p_user_id
      and application.status in ('pending', 'under_review')
  ) then
    raise exception 'P2P_APPLICATION_ALREADY_PENDING';
  end if;

  select nullif(btrim(user_row.full_name), ''), nullif(btrim(user_row.phone), '')
  into v_legal_name, v_phone
  from public.users user_row
  where user_row.id = p_user_id;
  if not found or v_legal_name is null then
    raise exception 'P2P_CANDIDATE_PROFILE_INCOMPLETE';
  end if;

  insert into public.p2p_beneficiary_applications (
    user_id, legal_name, phone, requested_channels, notes, status, invited_by
  ) values (
    p_user_id, v_legal_name, v_phone, array['bank_transfer']::text[],
    'Convite iniciado pela administração; aguarda confirmação do utilizador.',
    'pending', auth.uid()
  )
  returning id into v_application_id;

  insert into public.p2p_audit_logs (beneficiary_id, actor_id, action, metadata)
  values (
    null, auth.uid(), 'beneficiary.application.invited',
    jsonb_build_object(
      'application_id', v_application_id,
      'user_id', p_user_id,
      'user_consent_required', true
    )
  );
  insert into public.notifications (user_id, type, title, message, metadata)
  values (
    p_user_id, 'p2p_beneficiary_invitation',
    'Convite para candidatura P2P',
    'A AgriLink iniciou uma candidatura preliminar para beneficiário P2P. Reveja e confirme os seus dados na área P2P; isto não activa pagamentos nem garante aprovação.',
    jsonb_build_object(
      'application_id', v_application_id,
      'path', '/pagamentos/p2p'
    )
  );
  return v_application_id;
end;
$function$;

revoke all on function public.admin_create_p2p_beneficiary_application(uuid)
  from public, anon;
grant execute on function public.admin_create_p2p_beneficiary_application(uuid)
  to authenticated;

create or replace function public.submit_p2p_beneficiary_application(
  p_legal_name text,
  p_phone text,
  p_requested_channels text[],
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_application public.p2p_beneficiary_applications%rowtype;
  v_application_id uuid;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;
  if nullif(btrim(p_legal_name), '') is null then
    raise exception 'LEGAL_NAME_REQUIRED';
  end if;
  if coalesce(array_length(p_requested_channels, 1), 0) = 0 then
    raise exception 'PAYMENT_CHANNEL_REQUIRED';
  end if;

  select * into v_application
  from public.p2p_beneficiary_applications application
  where application.user_id = auth.uid()
    and application.status in ('pending', 'under_review')
  order by application.created_at desc
  limit 1
  for update;

  if found then
    if v_application.invited_by is null or v_application.user_consent_at is not null then
      raise exception 'APPLICATION_ALREADY_PENDING';
    end if;
    update public.p2p_beneficiary_applications
    set legal_name = btrim(p_legal_name),
      phone = nullif(btrim(p_phone), ''),
      requested_channels = p_requested_channels,
      notes = nullif(btrim(p_notes), ''),
      user_consent_at = now(),
      updated_at = now()
    where id = v_application.id
    returning id into v_application_id;
    return v_application_id;
  end if;

  if not public.is_p2p_manual_bank_enabled() then
    raise exception 'P2P_COMPLIANCE_POLICY_NOT_ENABLED';
  end if;
  insert into public.p2p_beneficiary_applications (
    user_id, legal_name, phone, requested_channels, notes, user_consent_at
  ) values (
    auth.uid(), btrim(p_legal_name), nullif(btrim(p_phone), ''),
    p_requested_channels, nullif(btrim(p_notes), ''), now()
  )
  returning id into v_application_id;
  return v_application_id;
end;
$function$;

revoke all on function public.submit_p2p_beneficiary_application(text, text, text[], text)
  from public, anon;
grant execute on function public.submit_p2p_beneficiary_application(text, text, text[], text)
  to authenticated;


-- Source: 20261202210000_p2p_history_and_financial_receipt_archives.sql (history RPCs only)
create or replace function public.get_my_p2p_operations()
returns table (
  id uuid,
  buyer_id uuid,
  pre_order_id uuid,
  beneficiary_id uuid,
  beneficiary_account_id uuid,
  amount numeric,
  currency char(3),
  payment_channel text,
  status text,
  transfer_reference text,
  expires_at timestamptz,
  created_at timestamptz,
  actor_role text,
  buyer_payment_proof_path text,
  buyer_payment_proof_uploaded_at timestamptz,
  beneficiary_receipt_confirmed_by uuid,
  beneficiary_receipt_confirmed_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    order_row.id,
    order_row.buyer_id,
    order_row.pre_order_id,
    order_row.beneficiary_id,
    order_row.beneficiary_account_id,
    order_row.amount,
    order_row.currency,
    order_row.payment_channel,
    order_row.status,
    order_row.transfer_reference,
    order_row.expires_at,
    order_row.created_at,
    case
      when order_row.buyer_id = (select auth.uid()) then 'buyer'
      when exists (
        select 1 from public.p2p_beneficiaries beneficiary
        where beneficiary.id = order_row.beneficiary_id
          and beneficiary.user_id = (select auth.uid())
      ) then 'p2p_beneficiary'
      when exists (
        select 1
        from public.pre_orders pre_order
        join public.products product on product.id = pre_order.product_id
        where pre_order.id = order_row.pre_order_id
          and product.user_id = (select auth.uid())
      ) then 'seller'
      else 'admin'
    end,
    case
      when order_row.buyer_id = (select auth.uid())
        or exists (
          select 1 from public.p2p_beneficiaries beneficiary
          where beneficiary.id = order_row.beneficiary_id
            and beneficiary.user_id = (select auth.uid())
        )
        or public.is_root_admin((select auth.uid()))
        or public.has_admin_permission((select auth.uid()), 'manage_payments'::public.admin_permission)
      then order_row.buyer_payment_proof_path
      else null
    end,
    order_row.buyer_payment_proof_uploaded_at,
    order_row.beneficiary_receipt_confirmed_by,
    order_row.beneficiary_receipt_confirmed_at
  from public.p2p_orders order_row
  where public.p2p_actor_can_view_order(order_row.id, (select auth.uid()))
  order by order_row.created_at desc, order_row.id desc;
$$;

revoke all on function public.get_my_p2p_operations() from public, anon;
grant execute on function public.get_my_p2p_operations() to authenticated;

-- Keyset pagination for clients that should not download the entire ledger at once.
create or replace function public.get_my_p2p_operations_page(
  p_limit integer default 50,
  p_before_created_at timestamptz default null,
  p_before_id uuid default null
)
returns table (
  id uuid, buyer_id uuid, pre_order_id uuid, beneficiary_id uuid,
  beneficiary_account_id uuid, amount numeric, currency char(3),
  payment_channel text, status text, transfer_reference text,
  expires_at timestamptz, created_at timestamptz, actor_role text
)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'P2P_HISTORY_FORBIDDEN' using errcode='42501'; end if;
  if (p_before_created_at is null) <> (p_before_id is null) then
    raise exception 'P2P_HISTORY_CURSOR_INVALID' using errcode='22023';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'P2P_PAGE_LIMIT_INVALID' using errcode='22023';
  end if;
  return query
  select o.id,o.buyer_id,o.pre_order_id,o.beneficiary_id,o.beneficiary_account_id,
    o.amount,o.currency,o.payment_channel,o.status,o.transfer_reference,o.expires_at,o.created_at,
    case
      when o.buyer_id=auth.uid() then 'buyer'
      when exists(select 1 from public.p2p_beneficiaries b where b.id=o.beneficiary_id and b.user_id=auth.uid()) then 'p2p_beneficiary'
      when exists(select 1 from public.pre_orders po join public.products p on p.id=po.product_id where po.id=o.pre_order_id and p.user_id=auth.uid()) then 'seller'
      else 'admin'
    end
  from public.p2p_orders o
  where public.p2p_actor_can_view_order(o.id,auth.uid())
    and (p_before_created_at is null or (o.created_at,o.id)<(p_before_created_at,p_before_id))
  order by o.created_at desc,o.id desc
  limit p_limit;
end;
$$;

revoke all on function public.get_my_p2p_operations_page(integer,timestamptz,uuid) from public,anon;
grant execute on function public.get_my_p2p_operations_page(integer,timestamptz,uuid) to authenticated;

-- Receipt v2 adds the exact beneficiary account snapshot used by the P2P operation.
create or replace function public.get_p2p_transaction_receipt_v2(p_p2p_order_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_order public.p2p_orders%rowtype;
  v_trace public.p2p_fund_traces%rowtype;
  v_receipt jsonb;
  v_is_buyer boolean;
  v_is_beneficiary boolean;
  v_is_admin boolean;
begin
  if v_user_id is null or not public.p2p_actor_can_view_order(p_p2p_order_id,v_user_id) then
    raise exception 'P2P_RECEIPT_FORBIDDEN' using errcode='42501';
  end if;
  select * into v_order from public.p2p_orders where id=p_p2p_order_id;
  if not found then raise exception 'P2P_ORDER_NOT_FOUND' using errcode='P0002'; end if;
  v_is_buyer := v_order.buyer_id=v_user_id;
  v_is_beneficiary := exists(select 1 from public.p2p_beneficiaries b where b.id=v_order.beneficiary_id and b.user_id=v_user_id);
  v_is_admin := public.is_root_admin(v_user_id) or public.has_role(v_user_id,'admin'::public.app_role);
  v_receipt := public.get_p2p_transaction_receipt(p_p2p_order_id);
  -- Use the immutable destination snapshot captured when the payment was submitted;
  -- never reconstruct a historical receipt from a beneficiary account that may have changed.
  select * into v_trace from public.p2p_fund_traces where p2p_order_id=v_order.id;
  v_receipt := jsonb_set(v_receipt,'{beneficiary_account}',
    case when v_trace.p2p_order_id is null then 'null'::jsonb else jsonb_build_object(
      'channel',v_order.payment_channel,
      'account_holder',v_trace.destination_holder_snapshot,
      'currency',v_trace.destination_currency,
      'account_identifier',case when v_is_buyer or v_is_beneficiary or v_is_admin
        then v_trace.destination_account_identifier_snapshot else
        case when length(v_trace.destination_account_identifier_snapshot)>4
          then repeat('•',greatest(length(v_trace.destination_account_identifier_snapshot)-4,4))||right(v_trace.destination_account_identifier_snapshot,4)
          else v_trace.destination_account_identifier_snapshot end end,
      'account_last4',v_trace.destination_account_last4_snapshot
    ) end,true);
  return v_receipt;
end;
$$;

revoke all on function public.get_p2p_transaction_receipt_v2(uuid) from public,anon;
grant execute on function public.get_p2p_transaction_receipt_v2(uuid) to authenticated;


-- Keep the third-party P2P marketplace checkout disabled. The manual-bank gate is
-- deliberately locked until an approved custody provider and institutional destination exist.
REVOKE ALL ON FUNCTION public.create_p2p_order(uuid,text) FROM PUBLIC, anon, authenticated;
UPDATE public.p2p_manual_bank_configuration SET enabled = false WHERE singleton IS TRUE;

DO $p2p_gate_assert$
BEGIN
  IF public.is_p2p_manual_bank_enabled() IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'P2P_MANUAL_BANK_GATE_MUST_REMAIN_CLOSED';
  END IF;
  IF has_function_privilege('authenticated','public.create_p2p_order(uuid,text)','EXECUTE')
     OR has_function_privilege('anon','public.create_p2p_order(uuid,text)','EXECUTE') THEN
    RAISE EXCEPTION 'LEGACY_P2P_CHECKOUT_MUST_REMAIN_REVOKED';
  END IF;
END;
$p2p_gate_assert$;

NOTIFY pgrst, 'reload schema';
COMMIT;
