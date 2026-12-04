DO $test$
DECLARE
  v_archive_function text;
  v_list_function text;
  v_pending_function text;
  v_verify_function text;
  v_instructions_function text;
  v_order_matching_function text;
  v_archive_trigger_function text;
  v_live_destination_index text;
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
  v_pending_function := pg_get_functiondef(
    'public.admin_list_pending_p2p_bank_accounts()'::regprocedure
  );
  v_verify_function := pg_get_functiondef(
    'public.admin_verify_p2p_bank_account(uuid,text,text)'::regprocedure
  );
  v_instructions_function := pg_get_functiondef(
    'public.get_p2p_order_payment_instructions(uuid)'::regprocedure
  );
  v_order_matching_function := pg_get_functiondef(
    'public.create_p2p_order(uuid,text)'::regprocedure
  );
  v_archive_trigger_function := pg_get_functiondef(
    'public.guard_p2p_beneficiary_account_archive()'::regprocedure
  );
  SELECT indexdef INTO v_live_destination_index
  FROM pg_indexes
  WHERE schemaname='public' AND tablename='p2p_beneficiary_accounts'
    AND indexname='ux_p2p_beneficiary_accounts_live_destination';

  IF position('PAYMENT_ADMIN_REQUIRED' IN v_archive_function) = 0
    OR position('P2P_ACCOUNT_HAS_OPEN_ORDERS' IN v_archive_function) = 0
    OR position('status not in' IN lower(v_archive_function)) = 0
    OR position('p2p_matches' IN lower(v_archive_function)) = 0
    OR position('match_row.status in' IN lower(v_archive_function)) = 0
    OR position('accepted' IN lower(v_archive_function)) = 0
    OR position('p2p_account_archive_reason_required' IN lower(v_archive_function)) = 0
    OR position('archived_at = now()' IN v_archive_function) = 0
    OR position('if v_account.archived_at is not null then' IN lower(v_archive_function)) = 0
    OR position('admin.beneficiary_account.archived' IN v_archive_function) = 0
    OR position('archive_reason' IN lower(v_list_function)) = 0
    OR position('verified_at is distinct from old.verified_at' IN lower(v_archive_trigger_function)) = 0
    OR position('verified_by is distinct from old.verified_by' IN lower(v_archive_trigger_function)) = 0
    OR v_live_destination_index IS NULL
    OR position('where (archived_at is null)' IN lower(v_live_destination_index)) = 0
    OR position('archived_at is null' IN lower(v_pending_function)) = 0
    OR position('archived_at is null' IN lower(v_verify_function)) = 0
    OR position('archived_at is null' IN lower(v_instructions_function)) = 0
    OR position('for update' IN lower(v_archive_function)) = 0
    OR position('for share of a' IN lower(v_order_matching_function)) = 0
    OR position('a.archived_at is null' IN lower(v_order_matching_function)) = 0
    OR position('a.active is true' IN lower(v_order_matching_function)) = 0
    OR position('verified_at = null' IN v_archive_function) > 0
    OR NOT EXISTS (
      SELECT 1 FROM pg_trigger
      WHERE tgrelid = 'public.p2p_beneficiary_accounts'::regclass
        AND tgname = 'trg_guard_p2p_beneficiary_account_archive'
        AND NOT tgisinternal
    )
    OR has_function_privilege('anon',
      'public.admin_archive_p2p_beneficiary_account(uuid,text)', 'EXECUTE')
    OR NOT has_function_privilege('authenticated',
      'public.admin_archive_p2p_beneficiary_account(uuid,text)', 'EXECUTE')
  THEN
    RAISE EXCEPTION 'P2P account archive must be audited, terminal, admin-only, and excluded from live flows';
  END IF;
END;
$test$;
