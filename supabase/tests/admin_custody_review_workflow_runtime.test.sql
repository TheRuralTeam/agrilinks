begin;

do $runtime$
declare
  v_creator uuid := '80000000-0000-4000-8000-000000000101';
  v_reviewer uuid := '80000000-0000-4000-8000-000000000102';
  v_second_reviewer uuid := '80000000-0000-4000-8000-000000000103';
  v_recipient uuid;
  v_status text;
  v_count integer;
  v_rejected boolean := false;
  v_activation boolean;
  v_activation_state text;
begin
  insert into auth.users (
    id,aud,role,email,encrypted_password,email_confirmed_at,
    raw_app_meta_data,raw_user_meta_data,created_at,updated_at
  ) values
    (v_creator,'authenticated','authenticated','custody-creator@test.agrilink','synthetic-only',now(),
     '{"provider":"email","providers":["email"]}'::jsonb,
     '{"full_name":"Custody Creator QA","user_type":"admin"}'::jsonb,now(),now()),
    (v_reviewer,'authenticated','authenticated','custody-reviewer@test.agrilink','synthetic-only',now(),
     '{"provider":"email","providers":["email"]}'::jsonb,
     '{"full_name":"Custody Reviewer QA","user_type":"admin"}'::jsonb,now(),now()),
    (v_second_reviewer,'authenticated','authenticated','custody-reviewer-two@test.agrilink','synthetic-only',now(),
     '{"provider":"email","providers":["email"]}'::jsonb,
     '{"full_name":"Custody Reviewer Two QA","user_type":"admin"}'::jsonb,now(),now())
  on conflict (id) do nothing;

  insert into public.admin_permissions(user_id,permission)
  values (v_creator,'manage_payments'),(v_reviewer,'manage_payments'),(v_second_reviewer,'manage_payments')
  on conflict do nothing;

  insert into public.payment_authorized_recipients(
    display_name,channel,account_identifier,account_holder,bank_name,currency,active,
    created_by,verified_by,verified_at
  ) values (
    'Custody QA destination','bank_transfer','QA-CUSTODY-001',
    'AgriLink - Comércio e Prestação de Serviços','BFA','AOA',false,
    v_creator,v_reviewer,now()
  )
  returning id into v_recipient;

  perform set_config('request.jwt.claim.sub',v_creator::text,true);
  perform set_config('request.jwt.claim.role','authenticated',true);
  perform public.admin_configure_payment_recipient_custody(
    v_recipient,'agrilink_account','AgriLink - Comércio e Prestação de Serviços',null,'QA-BANK-OWNERSHIP-REF-001'
  );

  if (select custody_review_status from public.payment_authorized_recipients where id=v_recipient) <> 'pending_review'
    or (select active from public.payment_authorized_recipients where id=v_recipient)
    or (select custody_verified_at from public.payment_authorized_recipients where id=v_recipient) is not null then
    raise exception 'CUSTODY_CONFIGURATION_MUST_REMAIN_PENDING_AND_INACTIVE';
  end if;

  perform set_config('request.jwt.claim.sub',v_second_reviewer::text,true);
  begin
    perform public.admin_set_payment_recipient_active(v_recipient,true);
    raise exception 'TEST_EXPECTED_ACTIVATION_WITHOUT_CUSTODY_REJECTION';
  exception when invalid_parameter_value then
    if sqlerrm not like 'RECIPIENT_CUSTODY_MUST_BE_APPROVED%' then raise; end if;
  end;
  perform set_config('request.jwt.claim.sub',v_creator::text,true);

  insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
  values('payment-custody-evidence','payment-custody-evidence',false,10485760,array['application/pdf'])
  on conflict(id) do nothing;
  insert into storage.objects(bucket_id,name)
  values('payment-custody-evidence',v_recipient::text || '/qa-bank-statement.pdf');

  begin
    perform * from public.admin_review_payment_recipient_custody(
      v_recipient,'approve','QA-SELF-REVIEW-001','Tentativa de auto-aprovação',
      v_recipient::text || '/qa-bank-statement.pdf'
    );
    raise exception 'TEST_EXPECTED_SELF_REVIEW_REJECTION';
  exception when check_violation then
    if sqlerrm not like 'INDEPENDENT_CUSTODY_REVIEW_REQUIRED%' then raise; end if;
  end;

  perform set_config('request.jwt.claim.sub',v_reviewer::text,true);
  select review_status into v_status
  from public.admin_review_payment_recipient_custody(
    v_recipient,'approve','QA-BANK-STATEMENT-001','Titularidade e autorização verificadas contra documento bancário original.',
    v_recipient::text || '/qa-bank-statement.pdf'
  );
  if v_status <> 'approved'
    or (select custody_verified_by from public.payment_authorized_recipients where id=v_recipient) <> v_reviewer
    or (select custody_verified_at from public.payment_authorized_recipients where id=v_recipient) is null then
    raise exception 'INDEPENDENT_CUSTODY_APPROVAL_NOT_PERSISTED';
  end if;

  perform set_config('request.jwt.claim.sub',v_second_reviewer::text,true);
  select public.admin_set_payment_recipient_active(v_recipient,true) into v_activation;
  select format(
    'active=%s; result=%s; recipient_creator=%s; recipient_verifier=%s; actor=%s; custody_status=%s; custody_creator=%s; custody_verifier=%s; custody_reviewer=%s; verified_at=%s; custody_verified_at=%s',
    r.active,v_activation,r.created_by,r.verified_by,auth.uid(),r.custody_review_status,
    r.custody_created_by,r.custody_verified_by,r.custody_reviewed_by,r.verified_at,r.custody_verified_at
  ) into v_activation_state
  from public.payment_authorized_recipients r where r.id=v_recipient;
  if not coalesce(v_activation,false)
    or not (select active from public.payment_authorized_recipients where id=v_recipient) then
    raise exception 'APPROVED_CUSTODY_DESTINATION_MUST_BE_ACTIVATABLE_BY_THIRD_ADMIN'
      using detail=v_activation_state;
  end if;

  select review_status into v_status
  from public.admin_review_payment_recipient_custody(
    v_recipient,'suspend','QA-SUSPENSION-001','Suspensão de QA para confirmar bloqueio do destino.'
  );
  if v_status <> 'suspended'
    or (select custody_verified_at from public.payment_authorized_recipients where id=v_recipient) is not null
    or (select custody_verified_by from public.payment_authorized_recipients where id=v_recipient) is not null
    or (select active from public.payment_authorized_recipients where id=v_recipient)
    or (select activated_by from public.payment_authorized_recipients where id=v_recipient) is not null then
    raise exception 'CUSTODY_SUSPENSION_MUST_REVOKE_ELIGIBILITY';
  end if;

  perform set_config('request.jwt.claim.sub',v_reviewer::text,true);
  select review_status into v_status
  from public.admin_review_payment_recipient_custody(
    v_recipient,'needs_information','QA-ADDITIONAL-INFO-001','Solicitar declaração bancária actualizada.'
  );
  if v_status <> 'needs_information'
    or (select active from public.payment_authorized_recipients where id=v_recipient)
    or (select custody_verified_at from public.payment_authorized_recipients where id=v_recipient) is not null then
    raise exception 'REQUEST_INFORMATION_MUST_KEEP_DESTINATION_BLOCKED';
  end if;

  select review_status into v_status
  from public.admin_review_payment_recipient_custody(
    v_recipient,'reject','QA-REJECTION-001','Documento não comprova a titularidade legal.'
  );
  if v_status <> 'rejected'
    or (select active from public.payment_authorized_recipients where id=v_recipient)
    or (select custody_verified_at from public.payment_authorized_recipients where id=v_recipient) is not null then
    raise exception 'REJECTION_MUST_KEEP_DESTINATION_BLOCKED';
  end if;

  select count(*) into v_count from private.payment_recipient_custody_events where recipient_id=v_recipient;
  if v_count <> 5 then raise exception 'ALL_CUSTODY_DECISIONS_MUST_BE_AUDITED'; end if;

  begin
    update private.payment_recipient_custody_events set decision_note='tamper' where recipient_id=v_recipient;
    raise exception 'TEST_EXPECTED_CUSTODY_EVENT_UPDATE_REJECTION';
  exception when insufficient_privilege then
    if sqlerrm not like 'PAYMENT_RECIPIENT_CUSTODY_HISTORY_IS_APPEND_ONLY%' then raise; end if;
  end;

  begin
    delete from private.payment_recipient_custody_events where recipient_id=v_recipient;
    raise exception 'TEST_EXPECTED_CUSTODY_EVENT_DELETE_REJECTION';
  exception when insufficient_privilege then
    if sqlerrm not like 'PAYMENT_RECIPIENT_CUSTODY_HISTORY_IS_APPEND_ONLY%' then raise; end if;
  end;

  if not exists (
    select 1 from public.admin_list_payment_recipient_custody_events(v_recipient)
    where event_type='approved' and evidence_reference='QA-BANK-STATEMENT-001' and evidence_storage_path=(v_recipient::text || '/qa-bank-statement.pdf')
  ) then raise exception 'ADMIN_CUSTODY_HISTORY_RPC_MUST_RETURN_APPROVAL_EVIDENCE'; end if;
end;
$runtime$;

rollback;
