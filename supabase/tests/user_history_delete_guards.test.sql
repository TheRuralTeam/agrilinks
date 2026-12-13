-- Structural and ACL regression checks for retained user history.
do $user_history_delete_guards$
declare
  v_definition text;
begin
  if not exists (
    select 1 from pg_trigger
    where tgrelid = 'public.users'::regclass
      and tgname = 'trg_prevent_user_delete_with_retained_history'
      and not tgisinternal
  ) then
    raise exception 'USER_RETAINED_HISTORY_DELETE_TRIGGER_MISSING';
  end if;

  v_definition := pg_get_functiondef('public.admin_delete_user(uuid)'::regprocedure);
  if position('USER_HAS_RETAINED_FINANCIAL_OR_AUDIT_HISTORY_USE_DEACTIVATION' in v_definition) = 0
     or position('public.user_has_retained_marketplace_history' in v_definition) = 0
     or position('delete from public.comment_likes' in lower(v_definition))
        < position('USER_HAS_RETAINED_FINANCIAL_OR_AUDIT_HISTORY_USE_DEACTIVATION' in v_definition) then
    raise exception 'ADMIN_USER_DELETE_MUST_FAIL_BEFORE_DESTRUCTIVE_DELETES';
  end if;

  if to_regclass('public.payment_refunds') is null
     or not (select relrowsecurity from pg_class where oid = 'public.payment_refunds'::regclass)
     or has_table_privilege('anon', 'public.payment_refunds', 'SELECT')
     or has_table_privilege('authenticated', 'public.payment_refunds', 'INSERT')
     or has_table_privilege('authenticated', 'public.payment_refunds', 'UPDATE')
     or has_table_privilege('authenticated', 'public.payment_refunds', 'DELETE')
     or not has_table_privilege('authenticated', 'public.payment_refunds', 'SELECT')
     or not has_table_privilege('service_role', 'public.payment_refunds', 'INSERT') then
    raise exception 'PAYMENT_REFUNDS_SCHEMA_OR_PRIVILEGES_INVALID';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'payment_refunds'
      and policyname = 'payment_refunds_select_own'
      and cmd = 'SELECT'
  ) then
    raise exception 'PAYMENT_REFUNDS_OWNER_READ_POLICY_MISSING';
  end if;

  v_definition := pg_get_functiondef('public.user_has_retained_marketplace_history(uuid)'::regprocedure);
  if position('public.audit_logs' in v_definition) = 0
     or position('public.wallets' in v_definition) = 0
     or position('public.payment_intents' in v_definition) = 0
     or position('public.payment_allocations' in v_definition) = 0
     or position('public.pre_orders' in v_definition) = 0
     or position('public.orders' in v_definition) = 0
     or position('public.freight_loads' in v_definition) = 0
     or position('public.p2p_transaction_events' in v_definition) = 0
     or position('public.freight_delivery_evidence' in v_definition) = 0
     or position('public.order_transaction_events' in v_definition) = 0
     or position('public.freight_load_events' in v_definition) = 0
     or position('public.freight_tracking_locations' in v_definition) = 0
     or position('public.freight_settlements' in v_definition) = 0
     or position('public.delivery_tracking' in v_definition) = 0
     or position('public.driver_licenses' in v_definition) = 0
     or position('public.driver_vehicles' in v_definition) = 0
     or position('public.p2p_beneficiary_accounts' in v_definition) = 0
     or position('public.payment_refunds' in v_definition) = 0
     or position('public.payment_authorized_recipients' in v_definition) = 0
     or position('public.authorized_payment_reconciliations' in v_definition) = 0
     or position('public.p2p_beneficiary_control_events' in v_definition) = 0 then
    raise exception 'USER_HISTORY_GUARD_MISSING_RETAINED_LEDGER_REFERENCES';
  end if;

  if has_function_privilege('anon', 'public.admin_delete_user(uuid)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.admin_delete_user(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.user_has_retained_marketplace_history(uuid)', 'EXECUTE') then
    raise exception 'USER_DELETE_OR_HISTORY_HELPER_GRANTS_INVALID';
  end if;
end;
$user_history_delete_guards$;
