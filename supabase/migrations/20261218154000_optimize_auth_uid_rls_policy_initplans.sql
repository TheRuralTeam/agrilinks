-- Apply the PostgreSQL RLS initPlan optimization to policies that still call auth.uid()
-- per row. The scalar subquery is evaluated once per statement, preserving the same identity
-- predicate and policy roles/commands while avoiding repeated function evaluation.
BEGIN;

DO $migration$
DECLARE
  p record;
  v_roles text;
  v_qual text;
  v_check text;
  v_sql text;
  v_count integer := 0;
BEGIN
  FOR p IN
    SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
    FROM pg_policies
    WHERE schemaname = 'public'
      AND (coalesce(qual, '') || ' ' || coalesce(with_check, '')) ~* 'auth\\.uid\\s*\\('
      AND (coalesce(qual, '') || ' ' || coalesce(with_check, '')) !~* '\\(\\s*select\\s+auth\\.uid\\s*\\('
    ORDER BY tablename, policyname
  LOOP
    SELECT string_agg(quote_ident(role_name::text), ', ' ORDER BY role_name::text)
      INTO v_roles
    FROM unnest(p.roles) AS role_name;

    v_qual := CASE WHEN p.qual IS NULL THEN NULL
      ELSE regexp_replace(p.qual, 'auth\\.uid\\s*\\(\\s*\\)', '(select auth.uid())', 'gi') END;
    v_check := CASE WHEN p.with_check IS NULL THEN NULL
      ELSE regexp_replace(p.with_check, 'auth\\.uid\\s*\\(\\s*\\)', '(select auth.uid())', 'gi') END;

    EXECUTE format('DROP POLICY %I ON %I.%I', p.policyname, p.schemaname, p.tablename);

    v_sql := format(
      'CREATE POLICY %I ON %I.%I AS %s FOR %s TO %s%s%s',
      p.policyname, p.schemaname, p.tablename, p.permissive, p.cmd, v_roles,
      CASE WHEN v_qual IS NULL THEN '' ELSE format(' USING (%s)', v_qual) END,
      CASE WHEN v_check IS NULL THEN '' ELSE format(' WITH CHECK (%s)', v_check) END
    );
    EXECUTE v_sql;
    v_count := v_count + 1;
  END LOOP;

  RAISE NOTICE 'Optimized % public RLS policies', v_count;
END
$migration$;

COMMIT;
