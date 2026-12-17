-- Structural regression tests for the Multicaixa Express recipient receipt decision.
-- Safe to run after the matching migration in an isolated database.

do $test$
declare
  v_not_received_definition text;
  v_pending_list_definition text;
  v_guard_definition text;
begin
  if to_regclass('private.authorized_payment_receipt_reviews') is null then
    raise exception 'Private receipt review event ledger is missing';
  end if;

  if has_table_privilege('authenticated', 'private.authorized_payment_receipt_reviews', 'SELECT')
     or has_table_privilege('authenticated', 'private.authorized_payment_receipt_reviews', 'INSERT')
     or has_table_privilege('anon', 'private.authorized_payment_receipt_reviews', 'SELECT') then
    raise exception 'Receipt review events must not be directly accessible to client roles';
  end if;

  if not has_function_privilege('authenticated',
    'public.admin_record_authorized_recipient_payment_not_received(uuid,text)', 'EXECUTE')
     or has_function_privilege('anon',
    'public.admin_record_authorized_recipient_payment_not_received(uuid,text)', 'EXECUTE') then
    raise exception 'Only authenticated callers may reach the permission-checked no-receipt RPC';
  end if;

  select pg_get_functiondef(
    'public.admin_record_authorized_recipient_payment_not_received(uuid,text)'::regprocedure
  ) into v_not_received_definition;

  if position('assert_payment_admin' in v_not_received_definition) = 0
     or position('multicaixa_express' in v_not_received_definition) = 0
     or position('PAYER_CANNOT_REVIEW_OWN_PAYMENT' in v_not_received_definition) = 0
     or position('PAYMENT_ALREADY_RECONCILED' in v_not_received_definition) = 0
     or position('payment_intent.recipient_reported_not_received' in v_not_received_definition) = 0 then
    raise exception 'No-receipt decision must be admin-only, Express-only, auditable and blocked after reconciliation';
  end if;

  select pg_get_functiondef(
    'public.admin_list_pending_manual_payment_reconciliations()'::regprocedure
  ) into v_pending_list_definition;

  if position('recipient_receipt_review' in v_pending_list_definition) = 0
     or position('authorized_payment_receipt_reviews' in v_pending_list_definition) = 0 then
    raise exception 'Admin pending-payment projection must expose the latest recipient receipt decision';
  end if;

  select pg_get_functiondef(
    'private.guard_authorized_recipient_payment_success()'::regprocedure
  ) into v_guard_definition;

  if position('BUYER_PAYMENT_PROOF_REQUIRED' in v_guard_definition) = 0
     or position('INDEPENDENT_BANK_RECONCILIATION_REQUIRED' in v_guard_definition) = 0 then
    raise exception 'Authorized-recipient payments must not succeed without buyer proof and bank reconciliation';
  end if;

  if not exists (
    select 1
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'payment_intents'
      and t.tgname = 'guard_authorized_recipient_payment_success'
      and not t.tgisinternal
      and t.tgenabled <> 'D'
  ) then
    raise exception 'Payment-intent success guard trigger is missing or disabled';
  end if;
end;
$test$;
