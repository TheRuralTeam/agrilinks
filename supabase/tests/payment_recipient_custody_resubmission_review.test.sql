BEGIN;

DO $test$
DECLARE
  v_creator uuid := '82000000-0000-4000-8000-000000000101';
  v_first_reviewer uuid := '82000000-0000-4000-8000-000000000102';
  v_second_reviewer uuid := '82000000-0000-4000-8000-000000000103';
  v_recipient uuid;
  v_path text;
  v_status text;
BEGIN
  INSERT INTO auth.users (
    id,aud,role,email,encrypted_password,email_confirmed_at,
    raw_app_meta_data,raw_user_meta_data,created_at,updated_at
  ) VALUES
    (v_creator,'authenticated','authenticated','custody-resubmission-creator@test.agrilink','synthetic-only',now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      '{"full_name":"Custody Resubmission Creator QA","user_type":"admin"}'::jsonb,now(),now()),
    (v_first_reviewer,'authenticated','authenticated','custody-resubmission-reviewer@test.agrilink','synthetic-only',now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      '{"full_name":"Custody Resubmission Reviewer QA","user_type":"admin"}'::jsonb,now(),now()),
    (v_second_reviewer,'authenticated','authenticated','custody-resubmission-second@test.agrilink','synthetic-only',now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      '{"full_name":"Custody Resubmission Second Reviewer QA","user_type":"admin"}'::jsonb,now(),now())
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.admin_permissions(user_id,permission)
  VALUES (v_creator,'manage_payments'),(v_first_reviewer,'manage_payments'),(v_second_reviewer,'manage_payments')
  ON CONFLICT DO NOTHING;

  INSERT INTO public.payment_authorized_recipients(
    display_name,channel,account_identifier,account_holder,bank_name,currency,active,
    created_by,verified_by,verified_at
  ) VALUES (
    'Custody representative regression QA','bank_transfer','QA-CUSTODY-REP-REGRESSION',
    'Feliciano Cassoma','BFA','AOA',false,v_creator,v_first_reviewer,now()
  ) RETURNING id INTO v_recipient;

  PERFORM set_config('request.jwt.claim.sub',v_creator::text,true);
  PERFORM set_config('request.jwt.claim.role','authenticated',true);

  PERFORM public.admin_configure_payment_recipient_custody(
    v_recipient,
    'authorized_representative',
    'Feliciano Cassoma',
    'AgriLink - Comércio e Prestação de Serviços',
    'QA-REPRESENTATIVE-AUTHORIZATION-REF'
  );

  IF NOT EXISTS (
    SELECT 1 FROM private.payment_recipient_custody_events
    WHERE recipient_id=v_recipient AND event_type='resubmitted'
      AND new_status='pending_review'
  ) THEN
    RAISE EXCEPTION 'CUSTODY_RESUBMISSION_EVENT_NOT_RECORDED';
  END IF;

  INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
  VALUES('payment-custody-evidence','payment-custody-evidence',false,10485760,
    ARRAY['application/pdf','image/jpeg','image/png','image/webp'])
  ON CONFLICT(id) DO NOTHING;

  v_path := v_recipient::text || '/qa-representative-authorization.pdf';
  INSERT INTO storage.objects(bucket_id,name)
  VALUES('payment-custody-evidence',v_path);

  PERFORM set_config('request.jwt.claim.sub',v_first_reviewer::text,true);
  SELECT review_status INTO v_status
  FROM public.admin_review_payment_recipient_custody(
    v_recipient,'approve','QA-REPRESENTATIVE-DOC-FIRST',
    'Titular e autorização do representante conferidos na evidência original.',v_path
  );

  IF v_status <> 'awaiting_second_review' OR NOT EXISTS (
    SELECT 1 FROM private.payment_recipient_custody_events
    WHERE recipient_id=v_recipient AND event_type='first_review_approve'
      AND new_status='awaiting_second_review'
  ) THEN
    RAISE EXCEPTION 'CUSTODY_FIRST_REVIEW_EVENT_NOT_RECORDED';
  END IF;

  PERFORM set_config('request.jwt.claim.sub',v_second_reviewer::text,true);
  SELECT review_status INTO v_status
  FROM public.admin_review_payment_recipient_custody(
    v_recipient,'approve','QA-REPRESENTATIVE-DOC-SECOND',
    'Segunda revisão independente concluída.',v_path
  );

  IF v_status <> 'approved' OR NOT EXISTS (
    SELECT 1 FROM private.payment_recipient_custody_events
    WHERE recipient_id=v_recipient AND event_type='second_review_approve'
      AND new_status='approved'
  ) THEN
    RAISE EXCEPTION 'CUSTODY_SECOND_REVIEW_EVENT_NOT_RECORDED';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.payment_authorized_recipients
    WHERE id=v_recipient
      AND custody_model='authorized_representative'
      AND custody_owner_legal_name='Feliciano Cassoma'
      AND custody_principal_legal_name='AgriLink - Comércio e Prestação de Serviços'
      AND custody_review_status='approved'
      AND custody_verified_by=v_second_reviewer
      AND active=false
  ) THEN
    RAISE EXCEPTION 'REPRESENTATIVE_CUSTODY_APPROVAL_NOT_PERSISTED_OR_DESTINATION_NOT_BLOCKED';
  END IF;
END;
$test$;

ROLLBACK;
