-- QA clean-replay baseline: payment_providers is present in the deployed
-- schema and generated Supabase types, but its original CREATE TABLE migration
-- is absent from the tracked migration chain.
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
