-- Include the authenticated buyer's registered name in the reconciled payment receipt.
CREATE OR REPLACE FUNCTION public.get_confirmed_authorized_payment_receipt(p_pre_order_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_intent public.payment_intents%rowtype;
  v_reconciliation public.authorized_payment_reconciliations%rowtype;
  v_recipient public.payment_authorized_recipients%rowtype;
  v_receipt_number text;
  v_validation_hash text;
  v_material text;
  v_last_four text;
  v_buyer_name text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'TRANSACTION_RECEIPT_FORBIDDEN' USING errcode = '42501';
  END IF;

  SELECT intent.* INTO v_intent
  FROM public.payment_intents intent
  JOIN public.pre_orders pre_order ON pre_order.id = intent.pre_order_id
  JOIN public.authorized_payment_reconciliations reconciliation
    ON reconciliation.payment_intent_id = intent.id
  WHERE intent.pre_order_id = p_pre_order_id
    AND intent.user_id = v_uid
    AND pre_order.user_id = v_uid
    AND pre_order.payment_status = 'paid'
    AND intent.provider_id = 'agrilink_authorized_recipient'
    AND intent.purpose = 'order_payment'
    AND intent.status = 'succeeded'
    AND reconciliation.buyer_id = v_uid
    AND reconciliation.credited_amount = intent.amount
    AND reconciliation.currency = intent.currency
  ORDER BY reconciliation.reconciled_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PAYMENT_NOT_RECONCILED' USING errcode = '22023';
  END IF;

  SELECT reconciliation.* INTO v_reconciliation
  FROM public.authorized_payment_reconciliations reconciliation
  WHERE reconciliation.payment_intent_id = v_intent.id
    AND reconciliation.buyer_id = v_uid
    AND reconciliation.credited_amount = v_intent.amount
    AND reconciliation.currency = v_intent.currency
  ORDER BY reconciliation.reconciled_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'PAYMENT_NOT_RECONCILED' USING errcode = '22023';
  END IF;

  SELECT recipient.* INTO v_recipient
  FROM public.payment_authorized_recipients recipient
  WHERE recipient.id = v_reconciliation.recipient_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'AUTHORIZED_PAYMENT_RECIPIENT_NOT_FOUND' USING errcode = 'P0002';
  END IF;

  SELECT nullif(btrim(u.full_name), '') INTO v_buyer_name
  FROM public.users u
  WHERE u.id = v_uid;

  v_receipt_number := 'AGR-PAY-' || upper(substr(replace(v_intent.id::text, '-', ''), 1, 12));
  v_last_four := right(regexp_replace(coalesce(v_recipient.account_identifier, ''), '[^0-9]', '', 'g'), 4);
  v_material := concat_ws(
    '|', v_receipt_number, v_intent.id, v_intent.pre_order_id,
    v_reconciliation.id, v_reconciliation.bank_credit_reference,
    v_reconciliation.credited_amount, v_reconciliation.currency,
    v_reconciliation.credited_at, v_reconciliation.reconciled_at
  );
  v_validation_hash := upper(encode(public.digest(v_material, 'sha256'), 'hex'));

  RETURN jsonb_build_object(
    'receipt_number', v_receipt_number,
    'validation_hash', v_validation_hash,
    'generated_at', now(),
    'payment_intent_id', v_intent.id,
    'pre_order_id', v_intent.pre_order_id,
    'buyer_name', coalesce(v_buyer_name, 'Comprador AgriLink'),
    'amount', v_reconciliation.credited_amount,
    'currency', v_reconciliation.currency,
    'transfer_reference', v_reconciliation.buyer_transfer_reference,
    'bank_credit_reference', v_reconciliation.bank_credit_reference,
    'credited_at', v_reconciliation.credited_at,
    'reconciled_at', v_reconciliation.reconciled_at,
    'recipient', jsonb_build_object(
      'name', v_recipient.display_name,
      'bank_name', v_recipient.bank_name,
      'account_last_four', nullif(v_last_four, '')
    )
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.get_confirmed_authorized_payment_receipt(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_confirmed_authorized_payment_receipt(uuid) TO authenticated;
NOTIFY pgrst, 'reload schema';
