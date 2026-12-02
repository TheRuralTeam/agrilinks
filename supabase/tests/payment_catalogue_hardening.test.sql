-- Structural regression tests for P2P payment catalogue hardening.
-- Read-only assertions; safe to execute against an isolated database or production.

do $test$
declare
  v_definition text;
begin
  if has_function_privilege('authenticated', 'public.admin_complete_p2p_order(uuid,text)', 'EXECUTE') then
    raise exception 'Authenticated users must not execute legacy P2P completion';
  end if;

  if has_function_privilege('authenticated', 'public.create_p2p_order(uuid,text)', 'EXECUTE') then
    raise exception 'Marketplace purchases must not create orders for third-party P2P beneficiaries';
  end if;

  if not has_function_privilege('authenticated',
    'public.admin_confirm_authorized_recipient_payment(uuid,text,numeric,text,uuid,timestamp with time zone,text,text)',
    'EXECUTE') then
    raise exception 'Authenticated role must be able to reach the permission-checked reconciliation RPC';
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
