DO $test$
DECLARE
  v_proof_columns boolean;
  v_private_bucket boolean;
  v_upload_policy boolean;
  v_proof_rpc_guards boolean;
  v_beneficiary_confirmation boolean;
  v_purchase_release_guard boolean;
  v_participant_link_policy boolean;
  v_admin_reconciliation_gate boolean;
  v_notification_trigger boolean;
BEGIN
  SELECT
    EXISTS (
      SELECT 1 FROM pg_attribute
      WHERE attrelid = 'public.p2p_orders'::regclass
        AND attname = 'buyer_payment_proof_path'
        AND NOT attisdropped
    )
    AND EXISTS (
      SELECT 1 FROM pg_attribute
      WHERE attrelid = 'public.p2p_orders'::regclass
        AND attname = 'beneficiary_receipt_confirmed_at'
        AND NOT attisdropped
    )
  INTO v_proof_columns;
  IF NOT v_proof_columns THEN
    RAISE EXCEPTION 'P2P orders must persist buyer proof and beneficiary confirmation';
  END IF;

  SELECT coalesce(bool_and(not bucket.public), false)
  INTO v_private_bucket
  FROM storage.buckets bucket
  WHERE bucket.id = 'p2p-payment-proofs'
    AND bucket.file_size_limit = 3145728
    AND bucket.allowed_mime_types @> array[
      'application/pdf', 'image/jpeg', 'image/png', 'image/webp'
    ]::text[];
  IF NOT v_private_bucket THEN
    RAISE EXCEPTION 'P2P payment proof bucket must be private and type/size limited';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM pg_trigger trigger_row
    JOIN pg_class table_row ON table_row.oid = trigger_row.tgrelid
    JOIN pg_namespace schema_row ON schema_row.oid = table_row.relnamespace
    WHERE schema_row.nspname = 'public'
      AND table_row.relname = 'p2p_orders'
      AND trigger_row.tgname = 'trg_notify_p2p_payment_proof_submitted'
      AND NOT trigger_row.tgisinternal
  ) INTO v_notification_trigger;
  IF NOT v_notification_trigger THEN
    RAISE EXCEPTION 'Payment proof submission must fan out notifications to the related parties';
  END IF;

  -- Storage object policies are consolidated by command/role. Assert the
  -- effective private bucket predicate rather than the retired policy name.
  SELECT EXISTS (
    SELECT 1
    FROM pg_policies policy
    WHERE policy.schemaname = 'storage'
      AND policy.tablename = 'objects'
      AND policy.policyname = 'storage_objects_insert_authenticated_consolidated'
      AND policy.cmd = 'INSERT'
      AND 'authenticated' = ANY(policy.roles)
      AND position('p2p-payment-proofs' IN coalesce(policy.with_check, '')) > 0
      AND position('order_row.buyer_id = auth.uid()' IN coalesce(policy.with_check, '')) > 0
      AND position('order_row.status = ''payment_pending''' IN coalesce(policy.with_check, '')) > 0
      AND position('order_row.buyer_payment_proof_path IS NULL' IN coalesce(policy.with_check, '')) > 0
  )
  INTO v_upload_policy;
  IF NOT v_upload_policy THEN
    RAISE EXCEPTION 'Payment proof uploads must be restricted by a storage policy';
  END IF;

  SELECT position(
    'P2P_ORDER_NOT_READY_FOR_TRANSFER_REPORT'
    IN pg_get_functiondef('public.submit_p2p_payment_trace_with_proof(uuid,text,text,text,text,timestamptz,text,text)'::regprocedure)
  ) > 0
  AND position(
    'P2P_PAYMENT_PROOF_UPLOAD_REQUIRED'
    IN pg_get_functiondef('public.submit_p2p_payment_trace_with_proof(uuid,text,text,text,text,timestamptz,text,text)'::regprocedure)
  ) > 0
  AND NOT has_function_privilege(
    'authenticated',
    'public.submit_p2p_payment_trace(uuid,text,text,text,text,timestamptz,text)',
    'EXECUTE'
  )
  INTO v_proof_rpc_guards;
  IF NOT v_proof_rpc_guards THEN
    RAISE EXCEPTION 'Buyer payment reporting must require the private proof upload RPC';
  END IF;

  SELECT position(
    'P2P_ORDER_NOT_READY_FOR_BENEFICIARY_CONFIRMATION'
    IN pg_get_functiondef('public.confirm_p2p_payment_received(uuid,text)'::regprocedure)
  ) > 0
  INTO v_beneficiary_confirmation;
  IF NOT v_beneficiary_confirmation THEN
    RAISE EXCEPTION 'Beneficiary confirmation must require the submitted payment proof';
  END IF;

  SELECT position(
    'requires_independent_bank_reconciliation'
    IN pg_get_functiondef('public.confirm_p2p_payment_received(uuid,text)'::regprocedure)
  ) > 0
  AND position(
    'purchase_released'
    IN pg_get_functiondef('public.confirm_p2p_payment_received(uuid,text)'::regprocedure)
  ) > 0
  AND position(
    'update public.pre_orders'
    IN lower(pg_get_functiondef('public.confirm_p2p_payment_received(uuid,text)'::regprocedure))
  ) = 0
  INTO v_purchase_release_guard;
  IF NOT v_purchase_release_guard THEN
    RAISE EXCEPTION 'Beneficiary confirmation must not release or pay the purchase';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM pg_policies policy
    WHERE policy.schemaname = 'storage'
      AND policy.tablename = 'objects'
      AND policy.policyname = 'storage_objects_select_authenticated_consolidated'
      AND policy.cmd = 'SELECT'
      AND 'authenticated' = ANY(policy.roles)
      AND position('p2p-payment-proofs' IN coalesce(policy.qual, '')) > 0
      AND position('order_row.buyer_payment_proof_path = objects.name' IN coalesce(policy.qual, '')) > 0
      AND position('beneficiary.user_id = auth.uid()' IN coalesce(policy.qual, '')) > 0
  )
  INTO v_participant_link_policy;
  IF NOT v_participant_link_policy THEN
    RAISE EXCEPTION 'Private proof reads must be participant-scoped';
  END IF;

  SELECT position(
    'beneficiary_receipt_confirmed_at is not null'
    IN pg_get_functiondef('public.admin_list_p2p_orders_ready_for_reconciliation()'::regprocedure)
  ) > 0
  AND position(
    'buyer_payment_proof_path is not null'
    IN pg_get_functiondef('public.admin_list_p2p_orders_ready_for_reconciliation()'::regprocedure)
  ) > 0
  AND position(
    'P2P_BENEFICIARY_RECEIPT_CONFIRMATION_REQUIRED'
    IN pg_get_functiondef('public.guard_p2p_completion_requires_beneficiary_and_bank_confirmation()'::regprocedure)
  ) > 0
  AND position(
    'P2P_BANK_RECONCILIATION_REQUIRED'
    IN pg_get_functiondef('public.guard_p2p_completion_requires_beneficiary_and_bank_confirmation()'::regprocedure)
  ) > 0
  AND position(
    'P2P_BANK_RECONCILIATION_REQUIRED'
    IN pg_get_functiondef('public.guard_pre_order_p2p_payment_release()'::regprocedure)
  ) > 0
  AND NOT has_function_privilege(
    'anon',
    'public.admin_list_p2p_orders_ready_for_reconciliation()',
    'EXECUTE'
  )
  INTO v_admin_reconciliation_gate;
  IF NOT v_admin_reconciliation_gate THEN
    RAISE EXCEPTION 'Admin reconciliation must require beneficiary receipt and independent bank evidence';
  END IF;
END;
$test$;
