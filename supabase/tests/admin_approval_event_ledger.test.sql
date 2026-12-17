DO $test$
DECLARE
  v_table text;
BEGIN
  IF to_regclass('private.admin_approval_events') IS NULL THEN
    RAISE EXCEPTION 'ADMIN_APPROVAL_EVENT_LEDGER_MISSING';
  END IF;

  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid='private.admin_approval_events'::regclass) THEN
    RAISE EXCEPTION 'ADMIN_APPROVAL_EVENT_LEDGER_RLS_REQUIRED';
  END IF;

  IF has_table_privilege('anon','private.admin_approval_events','SELECT')
     OR has_table_privilege('authenticated','private.admin_approval_events','SELECT')
     OR has_table_privilege('authenticated','private.admin_approval_events','INSERT')
     OR has_table_privilege('anon','private.admin_approval_events','INSERT') THEN
    RAISE EXCEPTION 'ADMIN_APPROVAL_EVENT_LEDGER_MUST_NOT_BE_CLIENT_WRITABLE_OR_READABLE';
  END IF;

  FOREACH v_table IN ARRAY ARRAY[
    'products',
    'driver_licenses',
    'driver_vehicles',
    'p2p_beneficiary_applications',
    'p2p_beneficiary_accounts',
    'marketplace_payout_beneficiaries',
    'payment_authorized_recipients',
    'sourcing_supplier_leads'
  ] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_trigger
      WHERE tgrelid = format('public.%I',v_table)::regclass
        AND tgname = 'trg_capture_admin_approval_event'
        AND NOT tgisinternal
    ) THEN
      RAISE EXCEPTION 'ADMIN_APPROVAL_CAPTURE_TRIGGER_MISSING_FOR_%', v_table;
    END IF;
  END LOOP;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid='private.admin_approval_events'::regclass
      AND tgname='trg_admin_approval_events_no_update_delete'
      AND NOT tgisinternal
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid='private.admin_approval_events'::regclass
      AND tgname='trg_admin_approval_events_no_truncate'
      AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'ADMIN_APPROVAL_EVENT_LEDGER_MUST_BE_APPEND_ONLY';
  END IF;

  IF has_function_privilege('anon','public.admin_list_approval_events(text,uuid,integer)','EXECUTE')
     OR NOT has_function_privilege('authenticated','public.admin_list_approval_events(text,uuid,integer)','EXECUTE') THEN
    RAISE EXCEPTION 'ADMIN_APPROVAL_HISTORY_RPC_GRANTS_INVALID';
  END IF;

  IF has_function_privilege('anon','private.capture_admin_approval_event()','EXECUTE')
     OR has_function_privilege('authenticated','private.capture_admin_approval_event()','EXECUTE') THEN
    RAISE EXCEPTION 'ADMIN_APPROVAL_CAPTURE_FUNCTION_MUST_NOT_BE_CLIENT_CALLABLE';
  END IF;
END;
$test$;
