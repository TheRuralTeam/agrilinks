do $test$
declare
  v_policy_exists boolean;
  v_broad_policy_exists boolean;
  v_rls_enabled boolean;
  v_authenticated_oid oid := 'authenticated'::regrole;
begin
  select c.relrowsecurity
  into v_rls_enabled
  from pg_class c
  where c.oid = 'public.freight_loads'::regclass;

  if v_rls_enabled is distinct from true then
    raise exception 'Freight-load row-level security must be enabled';
  end if;

  select exists (
    select 1
    from pg_policy p
    where p.polrelid = 'public.freight_loads'::regclass
      and p.polname = 'Marketplace and freight participants can read loads'
      and p.polcmd in ('r', '*')
      and v_authenticated_oid = any(p.polroles)
  ) into v_policy_exists;

  if not v_policy_exists then
    raise exception 'A scoped freight-load SELECT policy must be present';
  end if;

  select exists (
    select 1
    from pg_policy p
    where p.polrelid = 'public.freight_loads'::regclass
      and p.polcmd in ('r', '*')
      and (0 = any(p.polroles) or v_authenticated_oid = any(p.polroles))
      and (p.polqual is null or btrim(pg_get_expr(p.polqual, p.polrelid)) = 'true')
  ) into v_broad_policy_exists;

  if v_broad_policy_exists then
    raise exception 'An unconditional freight-load SELECT policy still exposes every row';
  end if;

  if has_table_privilege('anon', 'public.freight_loads', 'SELECT')
     or has_table_privilege('authenticated', 'public.freight_loads', 'UPDATE')
     or has_table_privilege('authenticated', 'public.freight_loads', 'DELETE') then
    raise exception 'Freight-load table privileges exceed the intended read/insert access';
  end if;

  if not has_table_privilege('authenticated', 'public.freight_loads', 'SELECT')
     or not has_table_privilege('authenticated', 'public.freight_loads', 'INSERT') then
    raise exception 'Authenticated marketplace and logistics clients lost required access';
  end if;

  raise notice 'PASS: freight-load SELECT is scoped and API privileges preserve required clients';
end;
$test$;
