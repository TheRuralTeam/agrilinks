-- The public profile table is the supported safe interface; this legacy RPC
-- may not exist in every clean reconstruction because it was not present in
-- all historical schema paths. Revoke privileges only when the exact signature
-- exists, preserving idempotent and environment-independent replay.

DO $$
BEGIN
  IF to_regprocedure('public.get_public_user_profile(uuid)') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.get_public_user_profile(uuid) FROM PUBLIC, anon, authenticated';
  END IF;
END;
$$;
