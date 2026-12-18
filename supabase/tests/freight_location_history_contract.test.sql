do $test$
declare
  v_rls_enabled boolean;
  v_policy_exists boolean;
  v_idempotency_index_exists boolean;
  v_function_definition text;
  v_authenticated_oid oid := 'authenticated'::regrole;
begin
  if to_regclass('public.freight_load_location_history') is null then
    raise exception 'GPS history table must be created by the versioned migration chain';
  end if;

  select c.relrowsecurity
    into v_rls_enabled
  from pg_class c
  where c.oid = 'public.freight_load_location_history'::regclass;

  if v_rls_enabled is distinct from true then
    raise exception 'GPS history must enforce row-level security';
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'freight_load_location_history'
      and column_name = 'client_sample_id'
      and data_type = 'uuid'
  ) then
    raise exception 'GPS history must store a stable client sample ID';
  end if;

  if not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'freight_load_locations'
      and column_name = 'sampled_at'
      and is_nullable = 'NO'
  ) then
    raise exception 'Latest GPS location must preserve its capture timestamp';
  end if;

  select exists (
    select 1
    from pg_policy p
    where p.polrelid = 'public.freight_load_location_history'::regclass
      and p.polcmd in ('r', '*')
      and v_authenticated_oid = any(p.polroles)
      and pg_get_expr(p.polqual, p.polrelid) ilike '%freight_loads%'
      and pg_get_expr(p.polqual, p.polrelid) ilike '%freight_load_id%'
  ) into v_policy_exists;

  if not v_policy_exists then
    raise exception 'GPS history must be readable only through a freight-party SELECT policy';
  end if;

  select exists (
    select 1
    from pg_index i
    join pg_class idx on idx.oid = i.indexrelid
    where i.indrelid = 'public.freight_load_location_history'::regclass
      and idx.relname = 'freight_load_location_history_client_sample_uidx'
      and i.indisunique
      and i.indisvalid
      and i.indpred is not null
  ) into v_idempotency_index_exists;

  if not v_idempotency_index_exists then
    raise exception 'GPS sample IDs must be protected by a unique partial index';
  end if;

  if has_table_privilege('anon', 'public.freight_load_location_history', 'SELECT')
    or has_table_privilege('anon', 'public.freight_load_location_history', 'INSERT')
    or has_table_privilege('authenticated', 'public.freight_load_location_history', 'INSERT')
    or has_table_privilege('authenticated', 'public.freight_load_location_history', 'UPDATE')
    or has_table_privilege('authenticated', 'public.freight_load_location_history', 'DELETE') then
    raise exception 'GPS history must not allow direct client writes or anonymous access';
  end if;

  if not has_table_privilege('authenticated', 'public.freight_load_location_history', 'SELECT') then
    raise exception 'Authenticated freight participants must retain scoped GPS history reads';
  end if;

  if to_regprocedure(
    'public.record_freight_load_location_sample(uuid,uuid,double precision,double precision,double precision,double precision,double precision,timestamp with time zone)'
  ) is null then
    raise exception 'Idempotent GPS sample RPC is missing';
  end if;

  if has_function_privilege(
    'anon',
    'public.record_freight_load_location_sample(uuid,uuid,double precision,double precision,double precision,double precision,double precision,timestamp with time zone)',
    'EXECUTE'
  ) or not has_function_privilege(
    'authenticated',
    'public.record_freight_load_location_sample(uuid,uuid,double precision,double precision,double precision,double precision,double precision,timestamp with time zone)',
    'EXECUTE'
  ) then
    raise exception 'Idempotent GPS RPC grants must be restricted to authenticated clients';
  end if;

  select pg_get_functiondef(
    'public.record_freight_load_location_sample(uuid,uuid,double precision,double precision,double precision,double precision,double precision,timestamp with time zone)'::regprocedure
  )
    into v_function_definition;

  if position('client_sample_id' in v_function_definition) = 0
    or position('ON CONFLICT' in upper(v_function_definition)) = 0
    or position('in_transit' in v_function_definition) = 0 then
    raise exception 'Idempotent GPS RPC must deduplicate samples and enforce in-transit authorization';
  end if;

  raise notice 'PASS: GPS history contract, participant-only reads, idempotency key and RPC privileges are present';
end;
$test$;
