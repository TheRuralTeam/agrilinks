-- Contract regression test for P2P bank onboarding before operator activation.
-- Account submission/review may happen for an approved applicant while the
-- operator remains pending KYC. It must never activate an account by itself.
BEGIN;

DO $$
DECLARE
  v_submit text := pg_get_functiondef(
    'public.submit_p2p_beneficiary_bank_account(text,text,text,numeric)'::regprocedure
  );
  v_review text := pg_get_functiondef(
    'public.admin_verify_p2p_bank_account(uuid,text,text)'::regprocedure
  );
  v_activation text := pg_get_functiondef(
    'public.admin_set_p2p_beneficiary_control(uuid,text,text)'::regprocedure
  );
BEGIN
  IF position('beneficiary.status IN (''pending'', ''active'')' IN v_submit) = 0
    OR position('application.status = ''approved''' IN v_submit) = 0
    OR position('application.user_consent_at IS NOT NULL' IN v_submit) = 0
    OR position('BANK_ACCOUNT_HOLDER_MUST_MATCH_VERIFIED_NAME' IN v_submit) = 0
    OR position('BANK_ACCOUNT_REVIEW_ALREADY_PENDING' IN v_submit) = 0 THEN
    RAISE EXCEPTION 'P2P bank submission must require approved consent and allow pending operators only';
  END IF;

  IF position('beneficiary.status IN (''pending'', ''active'')' IN v_review) = 0
    OR position('application.status = ''approved''' IN v_review) = 0
    OR position('application.user_consent_at IS NOT NULL' IN v_review) = 0
    OR position('v_beneficiary.user_id = auth.uid()' IN v_review) = 0
    OR position('BANK_ACCOUNT_HOLDER_MISMATCH' IN v_review) = 0 THEN
    RAISE EXCEPTION 'P2P bank review must allow pending operators and enforce independent review';
  END IF;

  IF position('LATEST_VERIFIED_KYC_REQUIRED_FOR_P2P_OPERATOR' IN v_activation) = 0
    OR position('VERIFIED_BANK_ACCOUNT_REQUIRED_FOR_P2P_ACTIVATION' IN v_activation) = 0 THEN
    RAISE EXCEPTION 'P2P operator activation must remain gated by latest KYC and verified bank account';
  END IF;

  IF has_function_privilege(
      'authenticated',
      'public.submit_p2p_beneficiary_bank_account(text,text,text,numeric)',
      'EXECUTE'
    ) IS NOT TRUE
    OR has_function_privilege(
      'anon',
      'public.submit_p2p_beneficiary_bank_account(text,text,text,numeric)',
      'EXECUTE'
    ) IS TRUE
    OR has_function_privilege(
      'anon',
      'public.admin_verify_p2p_bank_account(uuid,text,text)',
      'EXECUTE'
    ) IS TRUE THEN
    RAISE EXCEPTION 'P2P bank submission/review RPC permissions are not restricted correctly';
  END IF;
END;
$$;

ROLLBACK;
