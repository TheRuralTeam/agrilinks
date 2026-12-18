BEGIN;

-- Fresh replays can inherit EXECUTE on functions created before the
-- default-privilege hardening migration. Match the production invariant:
-- no SECURITY DEFINER function in the exposed public schema is executable
-- by anon directly or through PUBLIC. Explicit authenticated/service_role
-- grants are preserved.
DO $migration$
DECLARE
  v_function record;
BEGIN
  FOR v_function IN
    SELECT
      n.nspname AS schema_name,
      p.proname AS function_name,
      pg_get_function_identity_arguments(p.oid) AS arguments
    FROM pg_proc AS p
    JOIN pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind = 'f'
      AND p.prosecdef
  LOOP
    EXECUTE format(
      'REVOKE EXECUTE ON FUNCTION %I.%I(%s) FROM PUBLIC, anon',
      v_function.schema_name,
      v_function.function_name,
      v_function.arguments
    );
  END LOOP;
END
$migration$;

COMMIT;

-- Ledger version is aligned with the production migration record (20261218174100).
