begin;

do $$
begin
  if not exists (
    select 1 from pg_trigger t
    join pg_class c on c.oid=t.tgrelid
    join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname='freight_loads'
      and t.tgname='trg_create_freight_pairwise_conversations'
      and not t.tgisinternal
  ) then raise exception 'freight driver assignment chat trigger missing'; end if;

  if not exists (
    select 1 from pg_trigger t
    join pg_class c on c.oid=t.tgrelid
    join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname='p2p_disputes'
      and t.tgname='trg_create_p2p_support_pairwise_conversations'
      and not t.tgisinternal
  ) then raise exception 'P2P support assignment chat trigger missing'; end if;

  if has_function_privilege('authenticated', 'private.get_or_create_system_pair_conversation(uuid,uuid)', 'EXECUTE')
    or has_function_privilege('anon', 'private.get_or_create_system_pair_conversation(uuid,uuid)', 'EXECUTE') then
    raise exception 'internal pairwise conversation helper must not be callable by API roles';
  end if;
end;
$$;

rollback;
