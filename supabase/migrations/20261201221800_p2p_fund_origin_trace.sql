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

NOTIFY pgrst, 'reload schema';
