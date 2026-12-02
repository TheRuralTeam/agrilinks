-- Read-only contract checks for the configurable payment-recipient workflow.
do $$
declare
  v_settings public.payment_recipient_workflow_settings%rowtype;
  v_verify_definition text;
begin
  select * into v_settings
  from public.payment_recipient_workflow_settings
  where singleton = true;

  if not found then
    raise exception 'WORKFLOW_SETTINGS_SINGLETON_MISSING';
  end if;
  if v_settings.required_distinct_actors <> 3
     or not v_settings.require_independent_creator_verifier_activator then
    raise exception 'SEPARATION_OF_DUTIES_MUST_REMAIN_MANDATORY';
  end if;
  if v_settings.verification_method <> 'manual_review' then
    raise exception 'UNSUPPORTED_VERIFICATION_METHOD_ENABLED';
  end if;
  if not exists (
    select 1 from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'payment_authorized_recipients'
      and t.tgname = 'trg_enforce_payment_recipient_workflow_checks'
      and not t.tgisinternal
  ) then
    raise exception 'RECIPIENT_VALIDATION_TRIGGER_MISSING';
  end if;
  if not has_function_privilege('authenticated', 'public.admin_get_payment_recipient_workflow_settings()', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.admin_update_payment_recipient_workflow_settings(boolean,boolean,boolean)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.admin_verify_payment_recipient(uuid,text)', 'EXECUTE') then
    raise exception 'AUTHENTICATED_RPC_GRANTS_MISSING';
  end if;

  select pg_get_functiondef('public.admin_verify_payment_recipient(uuid,text)'::regprocedure)
    into v_verify_definition;
  if position('VERIFICATION_REFERENCE_REQUIRED' in v_verify_definition) = 0
     or position('SEPARATION_OF_DUTIES_REQUIRED' in v_verify_definition) = 0 then
    raise exception 'VERIFICATION_GUARDS_MISSING';
  end if;
end;
$$;
