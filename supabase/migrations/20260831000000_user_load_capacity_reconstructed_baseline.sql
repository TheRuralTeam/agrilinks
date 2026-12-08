-- Reconstructed baseline for the optional driver capacity attribute.
--
-- Recovery provenance:
-- public.users.load_capacity_kg exists in the linked Supabase catalog and is
-- consumed by the signup trigger and freight authorization functions, but no
-- active migration adds it. The live column is nullable numeric with no
-- default or additional constraint. This is a schema-only reconstruction.

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS load_capacity_kg numeric;
