-- The public profile table is the supported safe interface; this legacy RPC is absent from clean schema history.
-- Revoke it when upgrading databases where an older/manual deployment may still have the function.
DO $$
BEGIN
  IF to_regprocedure('public.get_public_user_profile(uuid)') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION public.get_public_user_profile(uuid) FROM PUBLIC, anon, authenticated;
  END IF;
END;
$$;
