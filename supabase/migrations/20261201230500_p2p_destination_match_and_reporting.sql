BEGIN;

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

NOTIFY pgrst, 'reload schema';
COMMIT;
