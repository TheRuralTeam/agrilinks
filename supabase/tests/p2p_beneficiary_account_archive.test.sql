DO $test$
DECLARE
  v_archive_function text;
  v_list_function text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid = 'public.p2p_beneficiary_accounts'::regclass
      AND attname = 'archived_at' AND NOT attisdropped
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid = 'public.p2p_beneficiary_accounts'::regclass
      AND attname = 'archived_by' AND NOT attisdropped
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid = 'public.p2p_beneficiary_accounts'::regclass
      AND attname = 'archive_reason' AND NOT attisdropped
  ) THEN
    RAISE EXCEPTION 'P2P account archive audit columns are required';
  END IF;

  v_archive_function := pg_get_functiondef(
    'public.admin_archive_p2p_beneficiary_account(uuid,text)'::regprocedure
  );
  v_list_function := pg_get_functiondef(
    'public.admin_list_p2p_beneficiary_accounts()'::regprocedure
  );

  IF position('PAYMENT_ADMIN_REQUIRED' IN v_archive_function) = 0
    OR position('P2P_ACCOUNT_HAS_OPEN_ORDERS' IN v_archive_function) = 0
    OR position('archived_at = now()' IN v_archive_function) = 0
    OR position('verified_at = null' IN v_archive_function) = 0
    OR position('admin.beneficiary_account.archived' IN v_archive_function) = 0
    OR position('archived_at' IN v_list_function) = 0
    OR has_function_privilege('anon',
      'public.admin_archive_p2p_beneficiary_account(uuid,text)', 'EXECUTE')
    OR NOT has_function_privilege('authenticated',
      'public.admin_archive_p2p_beneficiary_account(uuid,text)', 'EXECUTE')
  THEN
    RAISE EXCEPTION 'P2P account archive must be audited, admin-only, and protect in-flight orders';
  END IF;
END;
$test$;
