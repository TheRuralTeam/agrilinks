-- QA clean-replay baseline: these financial catalog/attempt tables are
-- present in the deployed schema and generated Supabase types, but their
-- original CREATE TABLE migrations are absent from the tracked migration chain.
-- Restore the payment-intent metadata consumed by the P2P and marketplace
-- migrations; deployed databases already containing these columns are unchanged.
ALTER TABLE public.payment_intents
  ADD COLUMN IF NOT EXISTS purpose text NOT NULL DEFAULT 'wallet_topup',
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS provider_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS refunded_amount numeric(15,2) NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.payment_providers (
  id text PRIMARY KEY CHECK (id ~ '^[a-z][a-z0-9_-]{1,49}$'),
  display_name text NOT NULL CHECK (length(btrim(display_name)) BETWEEN 2 AND 160),
  enabled boolean NOT NULL DEFAULT false,
  test_mode boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.payment_providers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.payment_providers FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.payment_providers TO service_role;

CREATE TABLE IF NOT EXISTS public.payment_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_intent_id uuid NOT NULL REFERENCES public.payment_intents(id) ON DELETE CASCADE,
  provider_id text NOT NULL REFERENCES public.payment_providers(id) ON DELETE RESTRICT,
  attempt_number integer NOT NULL CHECK (attempt_number > 0),
  status text NOT NULL DEFAULT 'pending',
  provider_reference text,
  request_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  response_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  failure_code text,
  failure_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (payment_intent_id, attempt_number)
);

ALTER TABLE public.payment_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.payment_attempts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.payment_attempts TO service_role;
