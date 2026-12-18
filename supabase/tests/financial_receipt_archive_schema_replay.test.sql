\set ON_ERROR_STOP on

DO $schema$
DECLARE
  missing_columns text[];
  missing_constraints text[];
BEGIN
  SELECT array_agg(expected.table_name||'.'||expected.column_name ORDER BY expected.table_name,expected.column_name)
  INTO missing_columns
  FROM (VALUES
    ('public.users','email'),
    ('public.users','cover_url'),
    ('public.digital_contracts','agent_id'),
    ('public.digital_contracts','driver_id'),
    ('public.payment_intents','order_id'),
    ('public.payment_intents','payer_phone'),
    ('public.payment_intents','failure_code'),
    ('public.payment_intents','failure_message'),
    ('public.payment_intents','checkout_url'),
    ('public.payment_intents','qr_code_payload'),
    ('public.payment_intents','last_status_check_at'),
    ('public.payment_webhook_events','headers'),
    ('public.payment_webhook_events','received_ip'),
    ('public.payment_webhook_events','signature_valid'),
    ('public.payment_webhook_events','raw_body'),
    ('public.products','is_processed'),
    ('public.transactions','operation_id'),
    ('public.financial_receipt_archives','created_by')
  ) expected(table_name,column_name)
  WHERE NOT EXISTS (
    SELECT 1 FROM information_schema.columns actual
    WHERE actual.table_schema=split_part(expected.table_name,'.',1)
      AND actual.table_name=split_part(expected.table_name,'.',2)
      AND actual.column_name=expected.column_name
  );

  IF missing_columns IS NOT NULL THEN
    RAISE EXCEPTION 'Missing reconciled columns: %',array_to_string(missing_columns,', ');
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='users'
      AND column_name IN ('verification_code','verification_code_expires_at')
  ) THEN
    RAISE EXCEPTION 'Legacy one-time verification codes remain on public.users';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='financial_receipt_archives'
      AND column_name IN ('owner_id','mime_type')
  ) THEN
    RAISE EXCEPTION 'Legacy receipt archive columns remain';
  END IF;

  SELECT array_agg(expected.constraint_name ORDER BY expected.constraint_name)
  INTO missing_constraints
  FROM (VALUES
    ('digital_contracts_agent_id_fkey'),
    ('digital_contracts_driver_id_fkey'),
    ('payment_intents_order_id_fkey'),
    ('payment_intents_provider_id_fkey'),
    ('payment_intents_refunded_amount_check'),
    ('payment_webhook_events_provider_event_unique'),
    ('financial_receipt_archives_created_by_fkey'),
    ('financial_receipt_archives_sha256_check')
  ) expected(constraint_name)
  WHERE NOT EXISTS (
    SELECT 1 FROM pg_constraint c
    WHERE c.conname=expected.constraint_name
      AND c.conrelid IN (
        'public.digital_contracts'::regclass,
        'public.payment_intents'::regclass,
        'public.payment_webhook_events'::regclass,
        'public.financial_receipt_archives'::regclass
      )
  );

  IF missing_constraints IS NOT NULL THEN
    RAISE EXCEPTION 'Missing reconciled constraints: %',array_to_string(missing_constraints,', ');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname='public' AND tablename='financial_receipt_archives'
      AND indexname='idx_financial_receipt_archives_entity'
  ) THEN
    RAISE EXCEPTION 'Missing financial receipt entity index';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_class c
    WHERE c.oid='public.financial_receipt_archives'::regclass AND c.relrowsecurity
  ) THEN
    RAISE EXCEPTION 'Financial receipt archive RLS is disabled';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='public' AND tablename='financial_receipt_archives'
      AND policyname='Users read related financial receipt archives'
  ) THEN
    RAISE EXCEPTION 'Current financial receipt participant policy is missing';
  END IF;

  IF to_regprocedure('public.can_view_financial_receipt(text,uuid,uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'Obsolete financial receipt access function remains';
  END IF;

  IF has_table_privilege('anon','public.payment_webhook_events','SELECT')
     OR has_table_privilege('authenticated','public.payment_webhook_events','SELECT')
     OR NOT has_table_privilege('service_role','public.payment_webhook_events','SELECT') THEN
    RAISE EXCEPTION 'Payment webhook events ACLs are not backend-only';
  END IF;

  IF has_table_privilege('anon','public.financial_receipt_archives','SELECT')
     OR NOT has_table_privilege('authenticated','public.financial_receipt_archives','SELECT') THEN
    RAISE EXCEPTION 'Financial receipt archive read ACLs are incorrect';
  END IF;
END
$schema$;
