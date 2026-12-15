DO $test$
DECLARE
  v_control_table boolean;
  v_append_only boolean;
  v_admin_rpc boolean;
  v_controlled_status boolean;
  v_receipt_guards boolean;
  v_receipt_is_buyer_scoped boolean;
  v_receipt_grants boolean;
  v_eligibility_is_buyer_scoped boolean;
BEGIN
  SELECT to_regclass('public.p2p_beneficiary_controls') IS NOT NULL
    AND to_regclass('public.p2p_beneficiary_control_events') IS NOT NULL
  INTO v_control_table;
  IF NOT v_control_table THEN
    RAISE EXCEPTION 'Finance beneficiary control and audit tables must exist';
  END IF;

  IF NOT (
    SELECT relrowsecurity
    FROM pg_class
    WHERE oid = 'public.p2p_beneficiary_controls'::regclass
  ) OR has_table_privilege('anon', 'public.p2p_beneficiary_controls', 'SELECT')
    OR has_table_privilege('authenticated', 'public.p2p_beneficiary_controls', 'SELECT') THEN
    RAISE EXCEPTION 'Beneficiary control state must remain private behind admin RPCs';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.p2p_beneficiary_control_events'::regclass
      AND tgname = 'trg_prevent_p2p_beneficiary_control_event_mutation'
      AND NOT tgisinternal
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.p2p_beneficiary_control_events'::regclass
      AND tgname = 'trg_prevent_p2p_beneficiary_control_event_truncate'
      AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'Beneficiary control history must reject UPDATE, DELETE and TRUNCATE';
  END IF;

  SELECT position(
    'P2P_BENEFICIARY_CONTROL_HISTORY_IS_APPEND_ONLY'
    IN pg_get_functiondef('public.prevent_p2p_beneficiary_control_event_mutation()'::regprocedure)
  ) > 0
  INTO v_append_only;
  IF NOT v_append_only THEN
    RAISE EXCEPTION 'Beneficiary control history must be append-only';
  END IF;

  SELECT position(
    'PAYMENT_ADMIN_REQUIRED'
    IN pg_get_functiondef('public.admin_set_p2p_beneficiary_control(uuid,text,text)'::regprocedure)
  ) > 0
  AND position(
    'CANNOT_REVIEW_OWN_P2P_BENEFICIARY'
    IN pg_get_functiondef('public.admin_set_p2p_beneficiary_control(uuid,text,text)'::regprocedure)
  ) > 0
  AND position(
    'CONTROL_REASON_REQUIRED'
    IN pg_get_functiondef('public.admin_set_p2p_beneficiary_control(uuid,text,text)'::regprocedure)
  ) > 0
  INTO v_admin_rpc;
  IF NOT v_admin_rpc THEN
    RAISE EXCEPTION 'Beneficiary actions must require payment-admin authorization and a reason';
  END IF;

  IF position(
    'P_ACTION IS NULL'
    IN upper(pg_get_functiondef('public.admin_set_p2p_beneficiary_control(uuid,text,text)'::regprocedure))
  ) = 0 OR has_function_privilege(
    'anon',
    'public.admin_set_p2p_beneficiary_control(uuid,text,text)',
    'EXECUTE'
  ) OR NOT has_function_privilege(
    'authenticated',
    'public.admin_set_p2p_beneficiary_control(uuid,text,text)',
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'Beneficiary action validation and RPC grants must fail closed';
  END IF;

  SELECT position(
    'P2P_BENEFICIARY_BANNED'
    IN pg_get_functiondef('public.prevent_reactivation_of_banned_p2p_beneficiary()'::regprocedure)
  ) > 0
  INTO v_controlled_status;
  IF NOT v_controlled_status THEN
    RAISE EXCEPTION 'Banned beneficiaries must not be reactivated by other approval routines';
  END IF;

  SELECT position(
    'PAYMENT_NOT_RECONCILED'
    IN pg_get_functiondef('public.get_confirmed_authorized_payment_receipt(uuid)'::regprocedure)
  ) > 0
  AND position(
    'authorized_payment_reconciliations'
    IN pg_get_functiondef('public.get_confirmed_authorized_payment_receipt(uuid)'::regprocedure)
  ) > 0
  INTO v_receipt_guards;
  IF NOT v_receipt_guards THEN
    RAISE EXCEPTION 'Confirmed payment receipt must require a persisted bank reconciliation';
  END IF;

  SELECT position(
    'pre_order.user_id = v_uid'
    IN pg_get_functiondef('public.get_confirmed_authorized_payment_receipt(uuid)'::regprocedure)
  ) > 0
  INTO v_receipt_is_buyer_scoped;
  IF NOT v_receipt_is_buyer_scoped THEN
    RAISE EXCEPTION 'Confirmed payment receipt must be restricted to the purchasing user';
  END IF;

  SELECT has_function_privilege(
    'authenticated',
    'public.get_confirmed_authorized_payment_receipt(uuid)',
    'EXECUTE'
  ) AND NOT has_function_privilege(
    'anon',
    'public.get_confirmed_authorized_payment_receipt(uuid)',
    'EXECUTE'
  )
  INTO v_receipt_grants;
  IF NOT v_receipt_grants THEN
    RAISE EXCEPTION 'Confirmed receipt RPC must be available only to authenticated users';
  END IF;

  SELECT position(
    'pre_order.user_id = v_uid'
    IN pg_get_functiondef('public.get_my_confirmed_authorized_payment_receipt_ids()'::regprocedure)
  ) > 0
  AND position(
    'authorized_payment_reconciliations'
    IN pg_get_functiondef('public.get_my_confirmed_authorized_payment_receipt_ids()'::regprocedure)
  ) > 0
  INTO v_eligibility_is_buyer_scoped;
  IF NOT v_eligibility_is_buyer_scoped THEN
    RAISE EXCEPTION 'Receipt eligibility listing must be buyer-scoped and reconciliation-backed';
  END IF;
END;
$test$;
