-- Structural regression tests for P2P payment catalogue hardening.
-- Read-only assertions; safe to execute against an isolated database or production.

do $test$
declare
  v_definition text;
  v_legacy_verification_definition text;
  v_webhook_definition text;
  v_reconciliation_definition text;
begin
  if has_function_privilege('authenticated', 'public.admin_complete_p2p_order(uuid,text)', 'EXECUTE') then
    raise exception 'Authenticated users must not execute legacy P2P completion';
  end if;

  if has_function_privilege('authenticated', 'public.create_p2p_order(uuid,text)', 'EXECUTE') then
    raise exception 'Marketplace purchases must not create orders for third-party P2P beneficiaries';
  end if;

  select pg_get_functiondef('public.verify_authorized_recipient_payment(uuid)'::regprocedure)
  into v_legacy_verification_definition;
  if position('assert_payment_admin' in v_legacy_verification_definition) = 0
     or position('STRUCTURED_BANK_RECONCILIATION_REQUIRED' in v_legacy_verification_definition) = 0 then
    raise exception 'Legacy recipient verification must fail closed and require independent bank-credit reconciliation';
  end if;

  select pg_get_functiondef('public.admin_confirm_authorized_recipient_payment(uuid,text,numeric,text,uuid,timestamp with time zone,text,text)'::regprocedure)
  into v_reconciliation_definition;
  if position('assert_payment_admin' in v_reconciliation_definition) = 0
     or position('PAYER_CANNOT_RECONCILE_OWN_PAYMENT' in v_reconciliation_definition) = 0
     or position('BANK_CREDIT_DOES_NOT_MATCH_PAYMENT_SNAPSHOT' in v_reconciliation_definition) = 0 then
    raise exception 'Manual reconciliation must enforce separate reviewer, financial permission and immutable payment snapshot';
  end if;

  select pg_get_functiondef('public.apply_wallet_payment_webhook(text,text,text,text,text,text,numeric,character)'::regprocedure)
  into v_webhook_definition;
  if has_function_privilege('anon', 'public.apply_wallet_payment_webhook(text,text,text,text,text,text,numeric,character)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.apply_wallet_payment_webhook(text,text,text,text,text,text,numeric,character)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.apply_wallet_payment_webhook(text,text,text,text,text,text,numeric,character)', 'EXECUTE')
     or position('v_intent.purpose is not null or v_intent.wallet_id is null' in v_webhook_definition) = 0
     or position('unsupported_payment_purpose' in v_webhook_definition) = 0 then
    raise exception 'Webhook may only credit wallet intents and must reject marketplace/P2P purposes';
  end if;

  if not has_function_privilege('authenticated',
    'public.admin_confirm_authorized_recipient_payment(uuid,text,numeric,text,uuid,timestamp with time zone,text,text)',
    'EXECUTE')
     or has_function_privilege('anon',
       'public.admin_confirm_authorized_recipient_payment(uuid,text,numeric,text,uuid,timestamp with time zone,text,text)',
       'EXECUTE')
     or has_function_privilege('service_role',
       'public.admin_confirm_authorized_recipient_payment(uuid,text,numeric,text,uuid,timestamp with time zone,text,text)',
       'EXECUTE') then
    raise exception 'Only authenticated callers may reach the permission-checked reconciliation RPC';
  end if;

  if exists (
    select 1 from pg_class c
    where c.oid='public.authorized_payment_reconciliations'::regclass
      and pg_get_userbyid(c.relowner)='service_role'
  ) then
    raise exception 'service_role must not own the reconciliation table';
  end if;

  -- RLS is bypassed by service_role. Direct table writes must therefore be
  -- denied at the ACL layer; only the guarded SECURITY DEFINER RPC may insert.
  if has_table_privilege('anon', 'public.authorized_payment_reconciliations', 'SELECT')
     or has_table_privilege('anon', 'public.authorized_payment_reconciliations', 'INSERT')
     or has_table_privilege('anon', 'public.authorized_payment_reconciliations', 'UPDATE')
     or has_table_privilege('anon', 'public.authorized_payment_reconciliations', 'DELETE')
     or has_table_privilege('authenticated', 'public.authorized_payment_reconciliations', 'SELECT')
     or has_table_privilege('authenticated', 'public.authorized_payment_reconciliations', 'INSERT')
     or has_table_privilege('authenticated', 'public.authorized_payment_reconciliations', 'UPDATE')
     or has_table_privilege('authenticated', 'public.authorized_payment_reconciliations', 'DELETE')
     or has_table_privilege('service_role', 'public.authorized_payment_reconciliations', 'SELECT')
     or has_table_privilege('service_role', 'public.authorized_payment_reconciliations', 'INSERT')
     or has_table_privilege('service_role', 'public.authorized_payment_reconciliations', 'UPDATE')
     or has_table_privilege('service_role', 'public.authorized_payment_reconciliations', 'DELETE') then
    raise exception 'Reconciliation table must deny direct API and service_role access';
  end if;

  select pg_get_functiondef('public.admin_transition_marketplace_payout(uuid,text,text,text,text)'::regprocedure)
  into v_definition;
  if position('assert_payment_admin' in v_definition) = 0 then
    raise exception 'Payout transitions must require the dedicated financial permission';
  end if;

  if not exists (
    select 1 from pg_indexes
    where schemaname='public'
      and indexname='authorized_payment_reconciliations_recipient_bank_reference_uid'
  ) then
    raise exception 'Bank credit references must be unique per receiving account';
  end if;

  if public.payment_institution_type_for_channel('bank_transfer') is distinct from 'bank' then
    raise exception 'Bank transfer must map to a bank institution';
  end if;
  if public.payment_institution_type_for_channel('unitel_money') is distinct from 'mobile_money' then
    raise exception 'Unitel Money must map to a mobile money institution';
  end if;
  if public.payment_institution_type_for_channel('multicaixa_express') is distinct from 'payment_provider' then
    raise exception 'Multicaixa Express must map to a payment provider';
  end if;
  if public.payment_institution_type_for_channel('unsupported_channel') is not null then
    raise exception 'Unsupported channels must not resolve to an institution type';
  end if;
end;
$test$;
