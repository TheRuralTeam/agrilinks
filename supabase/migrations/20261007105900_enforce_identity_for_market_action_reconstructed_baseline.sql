-- Reconstructed baseline for the legal-action identity gate.
--
-- Recovery provenance:
-- The linked Supabase catalog contains this trigger function and the next
-- migration attaches it to freight_loads and futures_contracts. Its original
-- definition is present only in docs/qa/migration-archive, not in the active
-- migration chain. This definition is reconstructed from pg_get_functiondef
-- on the linked project; it is not claimed to be the original historical DDL.

CREATE OR REPLACE FUNCTION public.enforce_identity_for_market_action()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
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
