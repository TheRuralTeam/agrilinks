-- QA clean-replay baseline: this function was retained in the archived
-- 20261007090000 migration but is still required by active trigger migrations.
CREATE OR REPLACE FUNCTION public.enforce_identity_for_market_action()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_identity text;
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
$$;
