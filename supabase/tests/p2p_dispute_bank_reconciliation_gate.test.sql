begin;

do $$
declare
  v_oid oid;
  v_definition text;
begin
  v_oid := 'public.admin_reconcile_disputed_p2p_order(uuid,text,numeric,timestamptz,text,text)'::regprocedure;
  if not has_function_privilege('authenticated', v_oid, 'EXECUTE')
    or has_function_privilege('anon', v_oid, 'EXECUTE') then
    raise exception 'disputed bank reconciliation RPC grants are invalid';
  end if;

  select pg_get_functiondef('public.resolve_p2p_dispute(uuid,text,text,text)'::regprocedure)
  into v_definition;
  if position('BANK_RECONCILIATION_REQUIRED_BEFORE_DISPUTE_RELEASE' in v_definition) = 0 then
    raise exception 'beneficiary dispute resolution is missing the independent bank reconciliation gate';
  end if;
  if position('bank_reconciled_by' in v_definition) = 0
    or position('bank_evidence_reference' in v_definition) = 0
    or position('bank_credited_amount' in v_definition) = 0 then
    raise exception 'dispute resolution does not validate the independent bank credit evidence';
  end if;
end;
$$;

rollback;
