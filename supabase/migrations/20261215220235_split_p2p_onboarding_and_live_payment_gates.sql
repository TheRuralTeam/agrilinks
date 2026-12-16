-- Separate beneficiary onboarding from live P2P settlement.
-- Candidates can complete consent, application review and submit bank details;
-- real P2P checkout remains disabled until a separately approved compliance gate opens.
BEGIN;

ALTER TABLE public.p2p_manual_bank_configuration
  ADD COLUMN IF NOT EXISTS onboarding_enabled boolean NOT NULL DEFAULT true;

UPDATE public.p2p_manual_bank_configuration
SET onboarding_enabled = true
WHERE singleton IS TRUE;

CREATE OR REPLACE FUNCTION public.is_p2p_beneficiary_onboarding_enabled()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT coalesce((
    SELECT configuration.onboarding_enabled
    FROM public.p2p_manual_bank_configuration AS configuration
    WHERE configuration.singleton IS TRUE
  ), false);
$function$;

REVOKE ALL ON FUNCTION public.is_p2p_beneficiary_onboarding_enabled() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_p2p_beneficiary_onboarding_enabled() TO authenticated;

-- These workflows are onboarding/KYC only. Keep order creation, matching,
-- payment submission and bank-credit reconciliation on the live-payment gate.
DO $migration$
DECLARE
  v_signature regprocedure;
  v_definition text;
  v_rewritten text;
  v_signatures regprocedure[] := ARRAY[
    'public.enforce_p2p_beneficiary_compliance_gate()'::regprocedure,
    'public.enforce_p2p_application_compliance_gate()'::regprocedure,
    'public.submit_p2p_beneficiary_application(text,text,text[],text)'::regprocedure,
    'public.admin_review_p2p_beneficiary_application_with_level(uuid,text,smallint,text,text)'::regprocedure,
    'public.admin_set_p2p_verification_level(uuid,smallint,text)'::regprocedure,
    'public.submit_p2p_beneficiary_bank_account(text,text,text,numeric)'::regprocedure,
    'public.admin_verify_p2p_bank_account(uuid,text,text)'::regprocedure
  ];
BEGIN
  FOREACH v_signature IN ARRAY v_signatures LOOP
    v_definition := pg_get_functiondef(v_signature);
    IF position('public.is_p2p_manual_bank_enabled()' IN v_definition) = 0 THEN
      RAISE EXCEPTION 'P2P_ONBOARDING_GATE_PATCH_NOT_APPLICABLE: %', v_signature;
    END IF;

    v_rewritten := replace(
      v_definition,
      'public.is_p2p_manual_bank_enabled()',
      'public.is_p2p_beneficiary_onboarding_enabled()'
    );

    IF v_rewritten = v_definition
      OR position('public.is_p2p_beneficiary_onboarding_enabled()' IN v_rewritten) = 0 THEN
      RAISE EXCEPTION 'P2P_ONBOARDING_GATE_PATCH_FAILED: %', v_signature;
    END IF;

    EXECUTE v_rewritten;
  END LOOP;
END;
$migration$;

-- Hard invariant: onboarding is open, but live payment execution remains closed.
DO $assertions$
BEGIN
  IF public.is_p2p_beneficiary_onboarding_enabled() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'P2P_BENEFICIARY_ONBOARDING_MUST_BE_ENABLED';
  END IF;
  IF public.is_p2p_manual_bank_enabled() IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'P2P_LIVE_PAYMENT_GATE_MUST_REMAIN_CLOSED';
  END IF;
  IF has_function_privilege('authenticated','public.create_p2p_order(uuid,text)','EXECUTE')
    OR has_function_privilege('anon','public.create_p2p_order(uuid,text)','EXECUTE') THEN
    RAISE EXCEPTION 'P2P_ORDER_CREATION_MUST_REMAIN_REVOKED';
  END IF;
END;
$assertions$;

NOTIFY pgrst, 'reload schema';
COMMIT;
