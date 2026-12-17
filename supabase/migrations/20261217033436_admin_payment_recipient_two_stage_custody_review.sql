BEGIN;
ALTER TABLE public.payment_authorized_recipients
  ADD COLUMN IF NOT EXISTS custody_first_review_status text,
  ADD COLUMN IF NOT EXISTS custody_first_reviewed_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS custody_first_reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS custody_first_review_reference text,
  ADD COLUMN IF NOT EXISTS custody_first_review_note text,
  ADD COLUMN IF NOT EXISTS custody_second_review_status text,
  ADD COLUMN IF NOT EXISTS custody_second_reviewed_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS custody_second_reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS custody_second_review_reference text,
  ADD COLUMN IF NOT EXISTS custody_second_review_note text;
ALTER TABLE public.payment_authorized_recipients DROP CONSTRAINT IF EXISTS payment_authorized_recipients_custody_review_status_check;
ALTER TABLE public.payment_authorized_recipients ADD CONSTRAINT payment_authorized_recipients_custody_review_status_check
  CHECK (custody_review_status IN ('not_configured','pending_review','awaiting_second_review','approved','rejected','needs_information','suspended'));

CREATE OR REPLACE FUNCTION public.admin_configure_payment_recipient_custody(p_recipient_id uuid,p_custody_model text,p_owner_legal_name text,p_partner_name text,p_authorization_reference text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE v_previous_status text; v_account_holder text;
BEGIN
  PERFORM public.assert_payment_admin();
  IF p_custody_model IS NULL OR p_custody_model NOT IN ('agrilink_account','licensed_partner','authorized_representative')
    OR nullif(btrim(p_owner_legal_name),'') IS NULL OR nullif(btrim(p_authorization_reference),'') IS NULL
    OR (p_custody_model IN ('licensed_partner','authorized_representative') AND nullif(btrim(p_partner_name),'') IS NULL) THEN
    RAISE EXCEPTION 'INSTITUTIONAL_CUSTODY_DETAILS_REQUIRED' USING ERRCODE='22023';
  END IF;
  SELECT custody_review_status,account_holder INTO v_previous_status,v_account_holder
  FROM public.payment_authorized_recipients WHERE id=p_recipient_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PAYMENT_RECIPIENT_NOT_FOUND' USING ERRCODE='P0002'; END IF;
  IF lower(regexp_replace(btrim(v_account_holder),'\s+',' ','g')) IS DISTINCT FROM lower(regexp_replace(btrim(p_owner_legal_name),'\s+',' ','g')) THEN
    RAISE EXCEPTION 'CUSTODY_OWNER_MUST_MATCH_BANK_ACCOUNT_HOLDER' USING ERRCODE='23514';
  END IF;
  UPDATE public.payment_authorized_recipients SET
    custody_model=p_custody_model,custody_owner_legal_name=btrim(p_owner_legal_name),
    custody_partner_name=CASE WHEN p_custody_model='licensed_partner' THEN btrim(p_partner_name) ELSE NULL END,
    custody_principal_legal_name=CASE WHEN p_custody_model='authorized_representative' THEN btrim(p_partner_name) ELSE NULL END,
    custody_authorization_reference=btrim(p_authorization_reference),custody_created_by=auth.uid(),
    custody_verified_by=NULL,custody_verified_at=NULL,custody_review_status='pending_review',
    custody_review_reference=NULL,custody_review_note=NULL,custody_reviewed_by=NULL,custody_reviewed_at=NULL,
    custody_first_review_status=NULL,custody_first_reviewed_by=NULL,custody_first_reviewed_at=NULL,
    custody_first_review_reference=NULL,custody_first_review_note=NULL,custody_second_review_status=NULL,
    custody_second_reviewed_by=NULL,custody_second_reviewed_at=NULL,custody_second_review_reference=NULL,
    custody_second_review_note=NULL,active=false,activated_by=NULL,updated_by=auth.uid(),updated_at=now()
  WHERE id=p_recipient_id;
  INSERT INTO private.payment_recipient_custody_events(recipient_id,actor_user_id,event_type,previous_status,new_status,evidence_reference,decision_note)
  VALUES(p_recipient_id,auth.uid(),'configured',v_previous_status,'pending_review',btrim(p_authorization_reference),'Enquadramento submetido para primeira revisão administrativa.');
END; $function$;

CREATE OR REPLACE FUNCTION public.admin_review_payment_recipient_custody(p_recipient_id uuid,p_decision text,p_evidence_reference text,p_decision_note text,p_evidence_storage_path text DEFAULT NULL)
RETURNS TABLE(review_status text,reviewed_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE v_recipient public.payment_authorized_recipients%rowtype; v_next_status text; v_stage text;
BEGIN
  PERFORM public.assert_payment_admin();
  IF p_decision IS NULL OR p_decision NOT IN ('approve','reject','needs_information','suspend')
    OR nullif(btrim(p_evidence_reference),'') IS NULL OR nullif(btrim(p_decision_note),'') IS NULL
    OR (p_decision='approve' AND nullif(btrim(p_evidence_storage_path),'') IS NULL) THEN
    RAISE EXCEPTION 'CUSTODY_REVIEW_DECISION_EVIDENCE_AND_REASON_REQUIRED' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_recipient FROM public.payment_authorized_recipients
  WHERE id=p_recipient_id AND archived_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PAYMENT_RECIPIENT_NOT_FOUND' USING ERRCODE='P0002'; END IF;
  IF v_recipient.custody_model NOT IN ('agrilink_account','licensed_partner','authorized_representative')
    OR v_recipient.custody_created_by IS NULL OR v_recipient.custody_created_by=auth.uid()
    OR nullif(btrim(v_recipient.custody_owner_legal_name),'') IS NULL
    OR nullif(btrim(v_recipient.custody_authorization_reference),'') IS NULL
    OR (v_recipient.custody_model='licensed_partner' AND nullif(btrim(v_recipient.custody_partner_name),'') IS NULL)
    OR lower(regexp_replace(btrim(v_recipient.custody_owner_legal_name),'\s+',' ','g')) IS DISTINCT FROM lower(regexp_replace(btrim(v_recipient.account_holder),'\s+',' ','g'))
    OR (v_recipient.custody_model='authorized_representative' AND nullif(btrim(v_recipient.custody_principal_legal_name),'') IS NULL) THEN
    RAISE EXCEPTION 'INDEPENDENT_CUSTODY_REVIEW_REQUIRED' USING ERRCODE='23514';
  END IF;
  IF p_evidence_storage_path IS NOT NULL AND (
    split_part(p_evidence_storage_path,'/',1)<>p_recipient_id::text OR NOT EXISTS(
      SELECT 1 FROM storage.objects o WHERE o.bucket_id='payment-custody-evidence' AND o.name=p_evidence_storage_path
    )) THEN RAISE EXCEPTION 'CUSTODY_EVIDENCE_FILE_NOT_FOUND_OR_OUT_OF_SCOPE' USING ERRCODE='23514'; END IF;

  IF v_recipient.custody_review_status='pending_review' THEN
    v_stage:='first_review';
    v_next_status:=CASE p_decision WHEN 'approve' THEN 'awaiting_second_review' WHEN 'reject' THEN 'rejected' WHEN 'needs_information' THEN 'needs_information' ELSE 'suspended' END;
    UPDATE public.payment_authorized_recipients SET
      custody_first_review_status=p_decision,custody_first_reviewed_by=auth.uid(),custody_first_reviewed_at=now(),
      custody_first_review_reference=btrim(p_evidence_reference),custody_first_review_note=btrim(p_decision_note),
      custody_review_status=v_next_status,custody_review_reference=btrim(p_evidence_reference),custody_review_note=btrim(p_decision_note),
      custody_reviewed_by=auth.uid(),custody_reviewed_at=now(),custody_verified_by=NULL,custody_verified_at=NULL,
      active=false,activated_by=NULL,updated_by=auth.uid(),updated_at=now()
    WHERE id=p_recipient_id;
  ELSIF v_recipient.custody_review_status='awaiting_second_review' THEN
    IF p_decision NOT IN ('approve','reject') THEN RAISE EXCEPTION 'SECOND_REVIEW_ONLY_APPROVE_OR_REJECT' USING ERRCODE='22023'; END IF;
    IF v_recipient.custody_first_reviewed_by IS NULL OR v_recipient.custody_first_reviewed_by=auth.uid()
      OR v_recipient.custody_created_by=auth.uid() THEN RAISE EXCEPTION 'SECOND_REVIEW_REQUIRES_DIFFERENT_ADMIN' USING ERRCODE='42501'; END IF;
    v_stage:='second_review'; v_next_status:=CASE p_decision WHEN 'approve' THEN 'approved' ELSE 'rejected' END;
    UPDATE public.payment_authorized_recipients SET
      custody_second_review_status=p_decision,custody_second_reviewed_by=auth.uid(),custody_second_reviewed_at=now(),
      custody_second_review_reference=btrim(p_evidence_reference),custody_second_review_note=btrim(p_decision_note),
      custody_review_status=v_next_status,custody_review_reference=btrim(p_evidence_reference),custody_review_note=btrim(p_decision_note),
      custody_reviewed_by=auth.uid(),custody_reviewed_at=now(),
      custody_verified_by=CASE WHEN p_decision='approve' THEN auth.uid() ELSE NULL END,
      custody_verified_at=CASE WHEN p_decision='approve' THEN now() ELSE NULL END,
      active=false,activated_by=NULL,updated_by=auth.uid(),updated_at=now()
    WHERE id=p_recipient_id;
  ELSE RAISE EXCEPTION 'CUSTODY_REVIEW_NOT_PENDING' USING ERRCODE='22023';
  END IF;
  INSERT INTO private.payment_recipient_custody_events(recipient_id,actor_user_id,event_type,previous_status,new_status,evidence_reference,decision_note,evidence_storage_path)
  VALUES(p_recipient_id,auth.uid(),v_stage||'_'||p_decision,v_recipient.custody_review_status,v_next_status,btrim(p_evidence_reference),btrim(p_decision_note),p_evidence_storage_path);
  INSERT INTO private.admin_approval_events(entity_type,entity_id,stage,previous_state,new_state,actor_id,reason,evidence_reference,source_table)
  VALUES('payment_recipient',p_recipient_id,CASE WHEN v_stage='first_review' THEN 'initial' ELSE 'second_review' END,
    v_recipient.custody_review_status,v_next_status,auth.uid(),btrim(p_decision_note),btrim(p_evidence_reference),'payment_authorized_recipients');
  RETURN QUERY SELECT v_next_status,now();
END; $function$;

DROP FUNCTION IF EXISTS public.admin_list_payment_recipient_custody();
CREATE FUNCTION public.admin_list_payment_recipient_custody()
RETURNS TABLE(
  recipient_id uuid,display_name text,channel text,bank_name text,account_holder text,custody_model text,
  custody_owner_legal_name text,custody_partner_name text,custody_authorization_reference text,custody_created_by uuid,
  custody_verified_by uuid,custody_verified_at timestamptz,active boolean,verified_at timestamptz,custody_principal_legal_name text,
  custody_review_status text,custody_review_reference text,custody_review_note text,custody_reviewed_by uuid,custody_reviewed_at timestamptz,
  custody_first_review_status text,custody_first_reviewed_by uuid,custody_first_reviewed_at timestamptz,custody_first_review_reference text,custody_first_review_note text,
  custody_second_review_status text,custody_second_reviewed_by uuid,custody_second_reviewed_at timestamptz,custody_second_review_reference text,custody_second_review_note text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
BEGIN
  PERFORM public.assert_payment_admin();
  RETURN QUERY SELECT r.id,r.display_name,r.channel,r.bank_name,r.account_holder,r.custody_model,r.custody_owner_legal_name,
    r.custody_partner_name,r.custody_authorization_reference,r.custody_created_by,r.custody_verified_by,r.custody_verified_at,
    r.active,r.verified_at,r.custody_principal_legal_name,r.custody_review_status,r.custody_review_reference,r.custody_review_note,
    r.custody_reviewed_by,r.custody_reviewed_at,r.custody_first_review_status,r.custody_first_reviewed_by,r.custody_first_reviewed_at,
    r.custody_first_review_reference,r.custody_first_review_note,r.custody_second_review_status,r.custody_second_reviewed_by,
    r.custody_second_reviewed_at,r.custody_second_review_reference,r.custody_second_review_note
  FROM public.payment_authorized_recipients r WHERE r.archived_at IS NULL
  ORDER BY CASE r.custody_review_status WHEN 'pending_review' THEN 0 WHEN 'awaiting_second_review' THEN 1
    WHEN 'needs_information' THEN 2 WHEN 'approved' THEN 3 WHEN 'rejected' THEN 4 WHEN 'suspended' THEN 5 ELSE 6 END,
    r.sort_order,r.created_at DESC;
END; $function$;
REVOKE ALL ON FUNCTION public.admin_configure_payment_recipient_custody(uuid,text,text,text,text) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.admin_review_payment_recipient_custody(uuid,text,text,text,text) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.admin_list_payment_recipient_custody() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_configure_payment_recipient_custody(uuid,text,text,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_review_payment_recipient_custody(uuid,text,text,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_payment_recipient_custody() TO authenticated;
COMMIT;