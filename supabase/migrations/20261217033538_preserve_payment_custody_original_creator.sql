CREATE OR REPLACE FUNCTION public.admin_configure_payment_recipient_custody(
  p_recipient_id uuid,p_custody_model text,p_owner_legal_name text,p_partner_name text,p_authorization_reference text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE v_previous_status text; v_account_holder text; v_original_creator uuid;
BEGIN
  PERFORM public.assert_payment_admin();
  IF p_custody_model IS NULL OR p_custody_model NOT IN ('agrilink_account','licensed_partner','authorized_representative')
    OR nullif(btrim(p_owner_legal_name),'') IS NULL OR nullif(btrim(p_authorization_reference),'') IS NULL
    OR (p_custody_model IN ('licensed_partner','authorized_representative') AND nullif(btrim(p_partner_name),'') IS NULL) THEN
    RAISE EXCEPTION 'INSTITUTIONAL_CUSTODY_DETAILS_REQUIRED' USING ERRCODE='22023';
  END IF;
  SELECT custody_review_status,account_holder,custody_created_by INTO v_previous_status,v_account_holder,v_original_creator
  FROM public.payment_authorized_recipients WHERE id=p_recipient_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PAYMENT_RECIPIENT_NOT_FOUND' USING ERRCODE='P0002'; END IF;
  IF lower(regexp_replace(btrim(v_account_holder),'\s+',' ','g')) IS DISTINCT FROM lower(regexp_replace(btrim(p_owner_legal_name),'\s+',' ','g')) THEN
    RAISE EXCEPTION 'CUSTODY_OWNER_MUST_MATCH_BANK_ACCOUNT_HOLDER' USING ERRCODE='23514';
  END IF;
  UPDATE public.payment_authorized_recipients SET custody_model=p_custody_model,custody_owner_legal_name=btrim(p_owner_legal_name),
    custody_partner_name=CASE WHEN p_custody_model='licensed_partner' THEN btrim(p_partner_name) ELSE NULL END,
    custody_principal_legal_name=CASE WHEN p_custody_model='authorized_representative' THEN btrim(p_partner_name) ELSE NULL END,
    custody_authorization_reference=btrim(p_authorization_reference),custody_created_by=coalesce(v_original_creator,auth.uid()),
    custody_verified_by=NULL,custody_verified_at=NULL,custody_review_status='pending_review',
    custody_review_reference=NULL,custody_review_note=NULL,custody_reviewed_by=NULL,custody_reviewed_at=NULL,
    custody_first_review_status=NULL,custody_first_reviewed_by=NULL,custody_first_reviewed_at=NULL,
    custody_first_review_reference=NULL,custody_first_review_note=NULL,custody_second_review_status=NULL,
    custody_second_reviewed_by=NULL,custody_second_reviewed_at=NULL,custody_second_review_reference=NULL,
    custody_second_review_note=NULL,active=false,activated_by=NULL,updated_by=auth.uid(),updated_at=now()
  WHERE id=p_recipient_id;
  INSERT INTO private.payment_recipient_custody_events(recipient_id,actor_user_id,event_type,previous_status,new_status,evidence_reference,decision_note)
  VALUES(p_recipient_id,auth.uid(),'resubmitted',v_previous_status,'pending_review',btrim(p_authorization_reference),
    'Enquadramento actualizado e submetido para nova primeira revisão; autoria original preservada.');
END; $function$;
REVOKE ALL ON FUNCTION public.admin_configure_payment_recipient_custody(uuid,text,text,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_configure_payment_recipient_custody(uuid,text,text,text,text) TO authenticated;