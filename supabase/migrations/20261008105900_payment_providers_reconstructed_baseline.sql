-- Reconstructed baseline for public.payment_providers.
--
-- Recovery provenance:
-- The linked Supabase catalog and supplied schema snapshot contain this table,
-- but no active migration creates it before 20261008110000 inserts the
-- AgriLink authorized-recipient provider row. Definition is reconstructed
-- from the read-only catalog; it is not claimed to be original historical DDL.

CREATE TABLE IF NOT EXISTS public.payment_providers (
  id text NOT NULL,
  display_name text NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  test_mode boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payment_providers_pkey PRIMARY KEY (id),
  CONSTRAINT payment_providers_id_check
    CHECK (id ~ '^[a-z][a-z0-9_-]{1,49}$')
);

ALTER TABLE public.payment_providers ENABLE ROW LEVEL SECURITY;
