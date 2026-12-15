-- Contract: onboarding is available while real P2P checkout stays locked.
DO $$
BEGIN
  IF public.is_p2p_beneficiary_onboarding_enabled() IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Expected beneficiary onboarding to be enabled';
  END IF;
  IF public.is_p2p_manual_bank_enabled() IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Expected live P2P settlement gate to remain disabled';
  END IF;
  IF has_function_privilege('authenticated','public.is_p2p_beneficiary_onboarding_enabled()','EXECUTE') IS NOT TRUE
    OR has_function_privilege('anon','public.is_p2p_beneficiary_onboarding_enabled()','EXECUTE') IS TRUE THEN
    RAISE EXCEPTION 'Onboarding gate RPC ACL is incorrect';
  END IF;
  IF has_function_privilege('authenticated','public.submit_p2p_beneficiary_application(text,text,text[],text)','EXECUTE') IS NOT TRUE THEN
    RAISE EXCEPTION 'Authenticated users must be able to submit beneficiary applications';
  END IF;
  IF position('is_p2p_beneficiary_onboarding_enabled' IN pg_get_functiondef('public.enforce_p2p_application_compliance_gate()'::regprocedure)) = 0
    OR position('is_p2p_manual_bank_enabled' IN pg_get_functiondef('public.enforce_p2p_application_compliance_gate()'::regprocedure)) > 0 THEN
    RAISE EXCEPTION 'Application trigger was not moved to the onboarding gate';
  END IF;
  IF position('is_p2p_beneficiary_onboarding_enabled' IN pg_get_functiondef('public.enforce_p2p_beneficiary_compliance_gate()'::regprocedure)) = 0
    OR position('is_p2p_manual_bank_enabled' IN pg_get_functiondef('public.enforce_p2p_beneficiary_compliance_gate()'::regprocedure)) > 0 THEN
    RAISE EXCEPTION 'Beneficiary trigger was not moved to the onboarding gate';
  END IF;
  IF position('is_p2p_beneficiary_onboarding_enabled' IN pg_get_functiondef('public.admin_set_p2p_verification_level(uuid,smallint,text)'::regprocedure)) = 0
    OR position('is_p2p_manual_bank_enabled' IN pg_get_functiondef('public.admin_set_p2p_verification_level(uuid,smallint,text)'::regprocedure)) > 0 THEN
    RAISE EXCEPTION 'Beneficiary verification-level RPC was not moved to the onboarding gate';
  END IF;
  IF has_function_privilege('authenticated','public.create_p2p_order(uuid,text)','EXECUTE')
    OR has_function_privilege('anon','public.create_p2p_order(uuid,text)','EXECUTE') THEN
    RAISE EXCEPTION 'P2P checkout must remain inaccessible';
  END IF;
END;
$$;
