begin;

do $$
declare
  v_oid oid;
begin
  v_oid := 'public.get_p2p_support_case_queue()'::regprocedure;
  if not has_function_privilege('authenticated', v_oid, 'EXECUTE')
    or has_function_privilege('anon', v_oid, 'EXECUTE') then
    raise exception 'support queue RPC grants are invalid';
  end if;

  v_oid := 'public.admin_list_p2p_support_agents()'::regprocedure;
  if not has_function_privilege('authenticated', v_oid, 'EXECUTE')
    or has_function_privilege('anon', v_oid, 'EXECUTE') then
    raise exception 'support agent directory RPC grants are invalid';
  end if;

  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname='get_p2p_support_case_queue'
      and pg_get_function_result(p.oid) like '%dispute_id uuid%'
      and pg_get_function_result(p.oid) like '%assigned_to uuid%'
  ) then raise exception 'support queue result contract is incomplete'; end if;
end;
$$;

rollback;
