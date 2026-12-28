DO $test$
DECLARE
  v_rls boolean;
BEGIN
  IF to_regclass('public.payment_attempts') IS NULL THEN
    RAISE EXCEPTION 'payment_attempts table is missing after clean replay';
  END IF;

  SELECT c.relrowsecurity INTO v_rls
  FROM pg_class AS c
  WHERE c.oid = 'public.payment_attempts'::regclass;
  IF v_rls IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'payment_attempts must have RLS enabled';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policy
    WHERE polrelid = 'public.payment_attempts'::regclass
      AND polname = 'payment_attempts_select_own'
      AND polcmd = 'r'
  ) THEN
    RAISE EXCEPTION 'payment_attempts owner-scoped SELECT policy is missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.payment_attempts'::regclass
      AND conname = 'payment_attempts_payment_intent_id_attempt_number_key'
      AND contype = 'u'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.payment_attempts'::regclass
      AND conname = 'payment_attempts_provider_id_provider_reference_key'
      AND contype = 'u'
  ) THEN
    RAISE EXCEPTION 'payment_attempts idempotency constraints are missing';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.payment_attempts'::regclass
      AND tgname = 'trg_payment_attempts_updated_at'
      AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'payment_attempts updated_at trigger is missing';
  END IF;
END;
$test$;
