begin;

do $$
begin
  if exists (
    select 1 from pg_trigger t
    join pg_class c on c.oid=t.tgrelid
    join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname='freight_loads'
      and t.tgname='trg_create_freight_pairwise_conversations'
      and not t.tgisinternal
  ) then raise exception 'non-revocable freight pairwise chat trigger must remain disabled'; end if;

  if exists (
    select 1 from pg_trigger t
    join pg_class c on c.oid=t.tgrelid
    join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname='p2p_disputes'
      and t.tgname='trg_create_p2p_support_pairwise_conversations'
      and not t.tgisinternal
  ) then raise exception 'non-revocable support pairwise chat trigger must remain disabled'; end if;

  if to_regprocedure('private.get_or_create_system_pair_conversation(uuid,uuid)') is not null then
    raise exception 'unrestricted internal pairwise helper must be removed until membership revocation exists';
  end if;
end;
$$;

rollback;
