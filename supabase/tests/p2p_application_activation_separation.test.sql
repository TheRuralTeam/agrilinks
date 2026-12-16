DO $test$
DECLARE
  v_approval text;
  v_activation text;
BEGIN
  IF NOT has_function_privilege('authenticated','public.admin_review_p2p_beneficiary_application_with_level(uuid,text,smallint,text,text)','EXECUTE')
    OR has_function_privilege('anon','public.admin_review_p2p_beneficiary_application_with_level(uuid,text,smallint,text,text)','EXECUTE')
    OR NOT has_function_privilege('authenticated','public.admin_set_p2p_beneficiary_control(uuid,text,text)','EXECUTE')
    OR has_function_privilege('anon','public.admin_set_p2p_beneficiary_control(uuid,text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'P2P approval/activation RPC grants are not restricted';
  END IF;

  SELECT pg_get_functiondef('public.admin_review_p2p_beneficiary_application_with_level(uuid,text,smallint,text,text)'::regprocedure)
  INTO v_approval;
  IF position('operator_activated' IN v_approval)=0
    OR position('LATEST_VERIFIED_KYC_AND_VERIFIED_BANK_ACCOUNT_REQUIRED' IN v_approval)=0
    OR position('public.admin_review_p2p_beneficiary_application(' IN v_approval)>0
    OR position('''pending''' IN v_approval)=0 THEN
    RAISE EXCEPTION 'P2P application approval must leave operator pending and must not call legacy activation';
  END IF;

  SELECT pg_get_functiondef('public.admin_set_p2p_beneficiary_control(uuid,text,text)'::regprocedure)
  INTO v_activation;
  IF position('LATEST_VERIFIED_KYC_REQUIRED_FOR_P2P_OPERATOR' IN v_activation)=0
    OR position('VERIFIED_BANK_ACCOUNT_REQUIRED_FOR_P2P_ACTIVATION' IN v_activation)=0
    OR position('private.latest_identity_verification_status' IN v_activation)=0 THEN
    RAISE EXCEPTION 'P2P activation must require latest verified KYC and an independently verified bank account';
  END IF;
END;
$test$;
