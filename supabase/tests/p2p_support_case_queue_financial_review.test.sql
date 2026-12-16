begin;

do $$
declare
  v_oid oid;
  v_result text;
begin
  v_oid := 'public.get_p2p_support_case_queue_v2()'::regprocedure;
  if not has_function_privilege('authenticated', v_oid, 'EXECUTE')
    or has_function_privilege('anon', v_oid, 'EXECUTE') then
    raise exception 'financial support queue RPC grants are invalid';
  end if;

  select pg_get_function_result(v_oid) into v_result;
  if position('bank_reconciled_at' in v_result) = 0
    or position('bank_credit_reference' in v_result) = 0
    or position('bank_credited_amount' in v_result) = 0 then
    raise exception 'financial support queue is missing bank reconciliation fields';
  end if;
end;
$$;

rollback;
