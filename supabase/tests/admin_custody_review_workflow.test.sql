do $test$
declare
  v_definition text;
begin
  if to_regclass('private.payment_recipient_custody_events') is null then
    raise exception 'CUSTODY_AUDIT_EVENT_TABLE_MISSING';
  end if;
  if not (select relrowsecurity from pg_class where oid='private.payment_recipient_custody_events'::regclass) then
    raise exception 'CUSTODY_AUDIT_EVENTS_MUST_ENABLE_RLS';
  end if;
  if not exists(select 1 from storage.buckets where id='payment-custody-evidence' and public is false
    and file_size_limit=10485760) then
    raise exception 'CUSTODY_EVIDENCE_BUCKET_MUST_BE_PRIVATE_AND_SIZE_LIMITED';
  end if;
  if not exists(select 1 from pg_policies where schemaname='storage' and tablename='objects'
    and policyname='payment_custody_evidence_admin_insert')
    or not exists(select 1 from pg_policies where schemaname='storage' and tablename='objects'
    and policyname='payment_custody_evidence_admin_select') then
    raise exception 'CUSTODY_EVIDENCE_STORAGE_POLICIES_MISSING';
  end if;
  if exists(select 1 from pg_policies where schemaname='storage' and tablename='objects'
    and policyname='payment_custody_evidence_admin_delete') then
    raise exception 'CUSTODY_EVIDENCE_MUST_NOT_BE_CLIENT_DELETABLE';
  end if;
  if has_table_privilege('anon','private.payment_recipient_custody_events','SELECT')
    or has_table_privilege('authenticated','private.payment_recipient_custody_events','SELECT') then
    raise exception 'CUSTODY_AUDIT_EVENTS_MUST_BE_PRIVATE';
  end if;
  if not exists(select 1 from pg_trigger where tgrelid='private.payment_recipient_custody_events'::regclass
    and tgname='trg_prevent_payment_recipient_custody_event_mutation' and not tgisinternal) then
    raise exception 'CUSTODY_AUDIT_EVENTS_MUST_BE_APPEND_ONLY';
  end if;
  if not exists(select 1 from pg_trigger where tgrelid='private.payment_recipient_custody_events'::regclass
    and tgname='trg_prevent_payment_recipient_custody_event_truncate' and not tgisinternal) then
    raise exception 'CUSTODY_AUDIT_EVENTS_MUST_REJECT_TRUNCATE';
  end if;

  select pg_get_functiondef('public.admin_review_payment_recipient_custody(uuid,text,text,text,text)'::regprocedure)
  into v_definition;
  if position('assert_payment_admin' in v_definition)=0
    or position('CUSTODY_REVIEW_DECISION_EVIDENCE_AND_REASON_REQUIRED' in v_definition)=0
    or position('INDEPENDENT_CUSTODY_REVIEW_REQUIRED' in v_definition)=0
    or position('custody_created_by=auth.uid()' in v_definition)=0
    or position('custody_verified_at' in v_definition)=0
    or position('v_recipient.account_holder' in v_definition)=0 then
    raise exception 'CUSTODY_REVIEW_RPC_MISSING_REQUIRED_GUARDS';
  end if;
  if has_function_privilege('anon','public.admin_review_payment_recipient_custody(uuid,text,text,text,text)','EXECUTE')
    or not has_function_privilege('authenticated','public.admin_review_payment_recipient_custody(uuid,text,text,text,text)','EXECUTE') then
    raise exception 'CUSTODY_REVIEW_RPC_GRANTS_INVALID';
  end if;

  if not has_function_privilege('authenticated','public.admin_list_payment_recipient_custody_events(uuid)','EXECUTE')
    or has_function_privilege('anon','public.admin_list_payment_recipient_custody_events(uuid)','EXECUTE') then
    raise exception 'CUSTODY_EVENT_HISTORY_RPC_GRANTS_INVALID';
  end if;

  if not exists(select 1 from pg_constraint where conrelid='public.payment_authorized_recipients'::regclass
    and conname='payment_authorized_recipients_custody_review_status_check') then
    raise exception 'CUSTODY_REVIEW_STATUS_CONSTRAINT_MISSING';
  end if;
  if not exists(select 1 from pg_constraint where conrelid='public.payment_authorized_recipients'::regclass
    and conname='payment_authorized_recipients_custody_review_approval_check' and convalidated) then
    raise exception 'CUSTODY_APPROVAL_STATE_MUST_MATCH_VERIFICATION_FIELDS';
  end if;
  if not exists(
    select 1 from public.payment_authorized_recipients
    where display_name='Legacy approved custody QA'
      and custody_review_status='approved'
      and custody_review_reference='QA-LEGACY-AUTH-REF'
      and custody_reviewed_by='70000000-0000-4000-8000-000000000002'
      and custody_reviewed_at='2026-12-01 10:00:00+00'::timestamptz
  ) then
    raise exception 'LEGACY_CUSTODY_APPROVAL_METADATA_NOT_BACKFILLED';
  end if;
  if to_regprocedure('public.admin_verify_payment_recipient_custody(uuid)') is not null then
    raise exception 'LEGACY_CUSTODY_APPROVAL_RPC_MUST_BE_REMOVED';
  end if;
  select pg_get_functiondef('public.admin_set_payment_recipient_active(uuid,boolean)'::regprocedure)
  into v_definition;
  if position('RECIPIENT_CUSTODY_MUST_BE_APPROVED' in v_definition)=0
    or position('custody_review_status' in v_definition)=0
    or position('assert_payment_admin' in v_definition)=0 then
    raise exception 'PAYMENT_RECIPIENT_ACTIVATION_MUST_REQUIRE_APPROVED_CUSTODY';
  end if;
  if has_function_privilege('anon','public.admin_set_payment_recipient_active(uuid,boolean)','EXECUTE')
    or not has_function_privilege('authenticated','public.admin_set_payment_recipient_active(uuid,boolean)','EXECUTE') then
    raise exception 'PAYMENT_RECIPIENT_ACTIVATION_RPC_GRANTS_INVALID';
  end if;
end;
$test$;
