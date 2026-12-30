BEGIN;

-- Restore the legacy PSP attempt table before Unitel migrations reference it.
-- Production already contains this table; this migration makes clean replay
-- reproduce its deployed structure without touching existing payment rows.
CREATE TABLE IF NOT EXISTS public.payment_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_intent_id uuid NOT NULL
    REFERENCES public.payment_intents(id) ON DELETE CASCADE,
  provider_id text NOT NULL
    REFERENCES public.payment_providers(id),
  attempt_number integer NOT NULL CHECK (attempt_number > 0),
  provider_reference text,
  status text NOT NULL DEFAULT 'created'
    CHECK (status IN ('created','pending','processing','succeeded','failed','cancelled','expired')),
  request_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  response_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  failure_code text,
  failure_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  CONSTRAINT payment_attempts_payment_intent_id_attempt_number_key
    UNIQUE (payment_intent_id, attempt_number),
  CONSTRAINT payment_attempts_provider_id_provider_reference_key
    UNIQUE (provider_id, provider_reference)
);

CREATE INDEX IF NOT EXISTS idx_payment_attempts_intent
  ON public.payment_attempts (payment_intent_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_attempts_status
  ON public.payment_attempts (status);

ALTER TABLE public.payment_attempts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS payment_attempts_select_own ON public.payment_attempts;
CREATE POLICY payment_attempts_select_own
  ON public.payment_attempts
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.payment_intents AS pi
      WHERE pi.id = payment_attempts.payment_intent_id
        AND pi.user_id = (SELECT auth.uid())
    )
  );

REVOKE ALL ON TABLE public.payment_attempts FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.payment_attempts TO authenticated;
GRANT ALL ON TABLE public.payment_attempts TO service_role;
DO $grant_schema_auditor$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_roles
    WHERE rolname = 'agrilink_schema_auditor'
  ) THEN
    EXECUTE 'GRANT SELECT ON TABLE public.payment_attempts TO agrilink_schema_auditor';
  END IF;
END
$grant_schema_auditor$;

DROP TRIGGER IF EXISTS trg_payment_attempts_updated_at ON public.payment_attempts;
CREATE TRIGGER trg_payment_attempts_updated_at
  BEFORE UPDATE ON public.payment_attempts
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

COMMIT;
