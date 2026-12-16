DO $test$
DECLARE
  v_confirmation_columns boolean;
  v_confirmation_rpc boolean;
  v_confirmation_guard boolean;
  v_beneficiary_name_exposed boolean;
  v_submitted_payment_required boolean;
  v_direct_update_revoked boolean;
BEGIN
  SELECT
    EXISTS (
      SELECT 1 FROM pg_attribute
      WHERE attrelid = 'public.p2p_orders'::regclass
        AND attname = 'destination_match_confirmed_by'
        AND NOT attisdropped
    )
    AND EXISTS (
      SELECT 1 FROM pg_attribute
      WHERE attrelid = 'public.p2p_orders'::regclass
        AND attname = 'destination_match_confirmed_at'
        AND NOT attisdropped
    )
  INTO v_confirmation_columns;
  IF NOT v_confirmation_columns THEN
    RAISE EXCEPTION 'Buyer destination confirmation must be persisted on the P2P order';
  END IF;

  SELECT NOT has_table_privilege('authenticated', 'public.p2p_orders', 'UPDATE')
  INTO v_direct_update_revoked;
  IF NOT v_direct_update_revoked THEN
    RAISE EXCEPTION 'Authenticated users must not be able to forge destination confirmation fields';
  END IF;

  SELECT position(
    'P2P_DESTINATION_NAME_MISMATCH'
    IN pg_get_functiondef('public.confirm_p2p_destination_match(uuid)'::regprocedure)
  ) > 0 INTO v_confirmation_rpc;
  IF NOT v_confirmation_rpc THEN
    RAISE EXCEPTION 'Destination confirmation RPC must compare verified beneficiary and account names';
  END IF;

  SELECT position(
    'P2P_DESTINATION_MATCH_CONFIRMATION_REQUIRED'
    IN pg_get_functiondef('public.enforce_p2p_destination_match_confirmation()'::regprocedure)
  ) > 0 INTO v_confirmation_guard;
  IF NOT v_confirmation_guard THEN
    RAISE EXCEPTION 'Payment submission must require server-recorded destination confirmation';
  END IF;

  SELECT position(
    'application.legal_name'
    IN pg_get_functiondef('public.get_p2p_order_payment_instructions(uuid)'::regprocedure)
  ) > 0 INTO v_beneficiary_name_exposed;
  IF NOT v_beneficiary_name_exposed THEN
    RAISE EXCEPTION 'Buyer must be shown the verified beneficiary name for comparison';
  END IF;

  SELECT
    position(
      '''payment_submitted'''
      IN pg_get_functiondef('public.open_p2p_dispute(uuid,text)'::regprocedure)
    ) > 0
    AND position(
      'P2P_PAYMENT_MUST_BE_SUBMITTED_BEFORE_DISPUTE'
      IN pg_get_functiondef('public.open_p2p_dispute(uuid,text)'::regprocedure)
    ) > 0
    AND position(
      '''payment_pending'''
      IN pg_get_functiondef('public.open_p2p_dispute(uuid,text)'::regprocedure)
    ) = 0
  INTO v_submitted_payment_required;
  IF NOT v_submitted_payment_required THEN
    RAISE EXCEPTION 'P2P disputes must require a submitted payment and trace';
  END IF;
END;
$test$;
