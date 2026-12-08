-- Reconstructed baseline for the internal API rate-limit buckets.
--
-- Recovery provenance:
-- The linked Supabase catalog and the supplied schema snapshot contain this
-- table, but no earlier CREATE TABLE migration exists in the repository.
-- The following migration revokes client access and later RPCs depend on it.
-- This definition is reconstructed from the live catalog; it is not claimed
-- to be the original historical migration.

CREATE TABLE IF NOT EXISTS public.api_rate_limits (
  bucket_key text PRIMARY KEY,
  window_started timestamptz NOT NULL DEFAULT now(),
  request_count integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.api_rate_limits ENABLE ROW LEVEL SECURITY;
