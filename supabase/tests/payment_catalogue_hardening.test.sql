begin;

select plan(8);

select ok(
  not has_function_privilege('authenticated', 'public.admin_complete_p2p_order(uuid,text)', 'EXECUTE'),
  'authenticated users cannot execute legacy P2P completion'
);

select ok(
  has_function_privilege('authenticated', 'public.admin_confirm_authorized_recipient_payment(uuid,text,numeric,text,uuid,timestamp with time zone,text,text)', 'EXECUTE'),
  'authenticated role can reach the permission-checked bank reconciliation RPC'
);

select ok(
  position('assert_payment_admin' in pg_get_functiondef('public.admin_transition_marketplace_payout(uuid,text,text,text,text)'::regprocedure)) > 0,
  'payout transitions require the dedicated financial permission'
);

select ok(
  exists (
    select 1 from pg_indexes
    where schemaname='public'
      and indexname='authorized_payment_reconciliations_recipient_bank_reference_uidx'
  ),
  'bank credit references are unique per receiving account'
);

select is(
  public.payment_institution_type_for_channel('bank_transfer'),
  'bank',
  'bank transfer maps only to a bank institution'
);

select is(
  public.payment_institution_type_for_channel('unitel_money'),
  'mobile_money',
  'Unitel Money maps to a mobile money institution'
);

select is(
  public.payment_institution_type_for_channel('multicaixa_express'),
  'payment_provider',
  'Multicaixa Express maps to a payment provider'
);

select is(
  public.payment_institution_type_for_channel('unsupported_channel'),
  null,
  'unsupported channels have no institution type'
);

select * from finish();
rollback;
