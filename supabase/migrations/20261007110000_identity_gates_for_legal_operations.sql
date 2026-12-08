-- Identity is required only when an operation creates a legal/market representation.
-- Keep the trigger function in the executable migration history: its former
-- definition existed only in the QA archive and therefore was absent on clean replay.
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

REVOKE ALL ON FUNCTION public.enforce_identity_for_market_action() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enforce_identity_for_market_action() TO authenticated;

DROP TRIGGER IF EXISTS trg_require_identity_for_freight_load ON public.freight_loads;
CREATE TRIGGER trg_require_identity_for_freight_load
BEFORE INSERT ON public.freight_loads
FOR EACH ROW EXECUTE FUNCTION public.enforce_identity_for_market_action();

DROP TRIGGER IF EXISTS trg_require_identity_for_futures_contract ON public.futures_contracts;
CREATE TRIGGER trg_require_identity_for_futures_contract
BEFORE INSERT ON public.futures_contracts
FOR EACH ROW EXECUTE FUNCTION public.enforce_identity_for_market_action();
