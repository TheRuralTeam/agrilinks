begin;
do $$
declare
  v_definition text;
begin
  if not has_function_privilege('authenticated','public.admin_list_financial_transactions(integer)','EXECUTE')
     or has_function_privilege('anon','public.admin_list_financial_transactions(integer)','EXECUTE')
     or has_function_privilege('public','public.admin_list_financial_transactions(integer)','EXECUTE') then
    raise exception 'FINANCIAL_TRANSACTION_FEED_ACL_INVALID';
  end if;

  select pg_get_functiondef('public.admin_list_financial_transactions(integer)'::regprocedure)
  into v_definition;

  if position('assert_payment_admin' in lower(v_definition))=0
     or position('public.transactions' in lower(v_definition))=0
     or position('public.payment_intents' in lower(v_definition))=0
     or position('public.p2p_orders' in lower(v_definition))=0
     or position('public.marketplace_payouts' in lower(v_definition))=0
     or position('public.payment_allocations' in lower(v_definition))=0 then
    raise exception 'FINANCIAL_TRANSACTION_FEED_MUST_COVER_ALL_FINANCIAL_LEDGERS';
  end if;
end;
$$;
rollback;
