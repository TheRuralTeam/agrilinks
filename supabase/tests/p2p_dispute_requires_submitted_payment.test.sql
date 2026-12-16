begin;

do $$
declare
  v_definition text;
begin
  select pg_get_functiondef('public.open_p2p_dispute(uuid,text)'::regprocedure)
  into v_definition;
  if position('P2P_PAYMENT_MUST_BE_SUBMITTED_BEFORE_DISPUTE' in v_definition) = 0
    or position('P2P_PAYMENT_TRACE_REQUIRED_BEFORE_DISPUTE' in v_definition) = 0
    or position('P2P_PAYMENT_INTENT_NOT_READY_FOR_DISPUTE' in v_definition) = 0 then
    raise exception 'P2P dispute must require a submitted, traceable payment intent';
  end if;
  if has_function_privilege('anon', 'public.open_p2p_dispute(uuid,text)', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.open_p2p_dispute(uuid,text)', 'EXECUTE') then
    raise exception 'P2P dispute RPC grants are invalid';
  end if;
end;
$$;

rollback;
