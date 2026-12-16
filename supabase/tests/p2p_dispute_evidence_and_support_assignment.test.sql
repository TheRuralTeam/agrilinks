begin;

do $$
declare
  v_bucket storage.buckets%rowtype;
  v_function_oid oid;
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='p2p_disputes' and column_name='assigned_to'
  ) then raise exception 'missing p2p_disputes.assigned_to'; end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='p2p_disputes' and column_name='assigned_at'
  ) then raise exception 'missing p2p_disputes.assigned_at'; end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='p2p_disputes' and column_name='assigned_by'
  ) then raise exception 'missing p2p_disputes.assigned_by'; end if;

  if not exists (
    select 1 from pg_class c
    join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname='p2p_dispute_evidence' and c.relrowsecurity
  ) then raise exception 'p2p_dispute_evidence RLS is not enabled'; end if;

  if has_table_privilege('authenticated', 'public.p2p_dispute_evidence', 'INSERT')
    or has_table_privilege('authenticated', 'public.p2p_dispute_evidence', 'UPDATE')
    or has_table_privilege('authenticated', 'public.p2p_dispute_evidence', 'DELETE') then
    raise exception 'authenticated must not mutate evidence rows directly';
  end if;
  if not has_table_privilege('authenticated', 'public.p2p_dispute_evidence', 'SELECT') then
    raise exception 'authenticated must be able to read RLS-scoped evidence';
  end if;

  select * into v_bucket from storage.buckets where id='p2p-dispute-evidence';
  if not found or v_bucket.public is distinct from false or v_bucket.file_size_limit <> 10485760 then
    raise exception 'private dispute evidence bucket configuration is invalid';
  end if;
  if v_bucket.allowed_mime_types is distinct from array['application/pdf','image/jpeg','image/png','image/webp']::text[] then
    raise exception 'dispute evidence MIME allowlist is invalid';
  end if;

  v_function_oid := 'public.submit_p2p_dispute_evidence(uuid,text,text,text,bigint,text)'::regprocedure;
  if not has_function_privilege('authenticated', v_function_oid, 'EXECUTE')
    or has_function_privilege('anon', v_function_oid, 'EXECUTE')
 then
    raise exception 'evidence RPC grants are invalid';
  end if;

  v_function_oid := 'public.assign_p2p_dispute_support(uuid,uuid,text)'::regprocedure;
  if not has_function_privilege('authenticated', v_function_oid, 'EXECUTE')
    or has_function_privilege('anon', v_function_oid, 'EXECUTE')
 then
    raise exception 'support assignment RPC grants are invalid';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname='public' and tablename='p2p_dispute_evidence'
      and policyname='P2P dispute evidence visible to participants and assigned support'
      and cmd='SELECT'
  ) then raise exception 'evidence participant/support read policy missing'; end if;

  if not exists (
    select 1 from pg_policies
    where schemaname='public' and tablename='p2p_disputes'
      and policyname='P2P disputes view authorized case actors'
      and cmd='SELECT'
  ) then raise exception 'authorized dispute case actor read policy missing'; end if;
  if (select count(*) from pg_policies where schemaname='public' and tablename='p2p_disputes' and cmd='SELECT') <> 1 then
    raise exception 'P2P disputes SELECT policies should be consolidated';
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname='public' and tablename='p2p_dispute_evidence'
      and cmd='SELECT' and qual like '%p2p_actor_can_view_order%'
  ) then raise exception 'evidence reads must use the definer actor-access contract'; end if;
  if not exists (
    select 1 from pg_policies
    where schemaname='storage' and tablename='objects'
      and policyname='P2P dispute evidence readable by authorized case actors'
      and cmd='SELECT' and qual like '%p2p_actor_can_view_order%'
  ) then raise exception 'storage evidence reads must use the definer actor-access contract'; end if;
end;
$$;

rollback;
