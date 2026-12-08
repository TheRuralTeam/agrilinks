-- The public profile table is the supported safe interface. The legacy RPC
-- may be absent from clean reconstruction because its original creation
-- migration is not in the repository. Revoke it when present, without making
-- clean replay depend on an undocumented historical function.
DO $function$
BEGIN
  IF to_regprocedure('public.get_public_user_profile(uuid)') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.get_public_user_profile(uuid) FROM PUBLIC, anon, authenticated';
  END IF;
END;
$function$;
