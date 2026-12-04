-- Restore the identity guard before migrations attach it to legal/market actions.
-- This function is present in production but its original source migration was archived.
-- Keep the hardened production search_path and do not grant direct client execution.

CREATE OR REPLACE FUNCTION public.enforce_identity_for_market_action()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public, pg_temp
AS $function$
DECLARE
  v_identity text;
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF public.is_root_admin(v_uid) OR public.is_super_root(v_uid) THEN
    RETURN NEW;
  END IF;

  SELECT NULLIF(btrim(identity_document), '')
  INTO v_identity
  FROM public.users
  WHERE id = v_uid;

  IF v_identity IS NULL THEN
    RAISE EXCEPTION 'IDENTITY_REQUIRED: informe o número do Bilhete de Identidade ou NIF antes de executar esta operação'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.enforce_identity_for_market_action() FROM PUBLIC, anon, authenticated;
