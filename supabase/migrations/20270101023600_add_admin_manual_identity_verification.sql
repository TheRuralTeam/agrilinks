-- Record an administrator's manual identity review for P2P onboarding.
-- All four checks are persisted exactly as reviewed. Any failed check rejects KYC.
-- The reviewer must be an independent payment administrator.
BEGIN;

CREATE OR REPLACE FUNCTION public.admin_record_manual_identity_verification(
  p_user_id uuid,
  p_document_type text,
  p_document_valid boolean,
  p_face_match boolean,
  p_liveness_confirmed boolean,
  p_bank_account_match boolean,
  p_evidence_reference text,
  p_note text DEFAULT NULL,
  p_issuing_country text DEFAULT 'AO'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_case uuid;
  v_ok boolean;
BEGIN
  IF auth.uid() IS NULL OR NOT (
    public.is_root_admin(auth.uid())
    OR public.has_admin_permission(auth.uid(), 'manage_payments'::public.admin_permission)
  ) THEN
    RAISE EXCEPTION 'PAYMENT_ADMIN_REQUIRED' USING errcode = '42501';
  END IF;

  IF p_user_id IS NULL OR p_user_id = auth.uid() THEN
    RAISE EXCEPTION 'INDEPENDENT_IDENTITY_REVIEW_REQUIRED' USING errcode = '42501';
  END IF;

  IF p_document_type IS NULL
    OR p_document_type NOT IN ('national_id', 'passport')
    OR p_issuing_country IS NULL
    OR upper(p_issuing_country) !~ '^[A-Z]{2}$'
    OR p_document_valid IS NULL
    OR p_face_match IS NULL
    OR p_liveness_confirmed IS NULL
    OR p_bank_account_match IS NULL THEN
    RAISE EXCEPTION 'INVALID_MANUAL_KYC_DATA' USING errcode = '22023';
  END IF;

  IF nullif(btrim(p_evidence_reference), '') IS NULL
    OR length(btrim(p_evidence_reference)) > 255
    OR length(coalesce(p_note, '')) > 500 THEN
    RAISE EXCEPTION 'KYC_EVIDENCE_REFERENCE_REQUIRED' USING errcode = '22023';
  END IF;

  v_ok := p_document_valid
    AND p_face_match
    AND p_liveness_confirmed
    AND p_bank_account_match;

  INSERT INTO private.identity_verification_cases (
    user_id,
    provider_key,
    provider_case_reference,
    document_type,
    issuing_country,
    status,
    identity_match,
    bank_account_match,
    face_match,
    liveness_passed,
    risk_level,
    provider_result_code,
    provider_completed_at,
    reviewed_by,
    reviewed_at,
    review_note
  )
  VALUES (
    p_user_id,
    'manual_admin_review',
    gen_random_uuid()::text,
    p_document_type,
    upper(p_issuing_country),
    CASE WHEN v_ok THEN 'verified' ELSE 'rejected' END,
    p_document_valid,
    p_bank_account_match,
    p_face_match,
    p_liveness_confirmed,
    CASE WHEN v_ok THEN 'low' ELSE 'unknown' END,
    'MANUAL_REVIEW',
    now(),
    auth.uid(),
    now(),
    nullif(btrim(p_note), '')
  )
  RETURNING id INTO v_case;

  INSERT INTO private.identity_verification_events (
    case_id,
    actor_user_id,
    event_type,
    event_metadata
  )
  VALUES (
    v_case,
    auth.uid(),
    'admin.manual_review_recorded',
    jsonb_build_object(
      'evidence_reference', btrim(p_evidence_reference),
      'approved', v_ok,
      'document_valid', p_document_valid,
      'face_match', p_face_match,
      'liveness_confirmed', p_liveness_confirmed,
      'bank_account_match', p_bank_account_match
    )
  );

  RETURN v_case;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_record_manual_identity_verification(
  uuid, text, boolean, boolean, boolean, boolean, text, text, text
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_record_manual_identity_verification(
  uuid, text, boolean, boolean, boolean, boolean, text, text, text
) TO authenticated;

GRANT EXECUTE ON FUNCTION public.admin_record_manual_identity_verification(
  uuid, text, boolean, boolean, boolean, boolean, text, text, text
) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
