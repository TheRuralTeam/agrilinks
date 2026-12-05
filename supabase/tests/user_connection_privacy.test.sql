-- Regression contract: public profile summaries must not expose the raw social graph.
DO $test$
DECLARE
  v_policy text;
  v_summary_definition text;
  v_rls_enabled boolean;
BEGIN
  SELECT c.relrowsecurity
    INTO v_rls_enabled
  FROM pg_class c
  WHERE c.oid = 'public.user_connections'::regclass;

  IF v_rls_enabled IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'USER_CONNECTIONS_RLS_MUST_BE_ENABLED';
  END IF;

  SELECT qual
    INTO v_policy
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename = 'user_connections'
    AND policyname = 'Users can read their own connections'
    AND cmd = 'SELECT';

  IF v_policy IS NULL
     OR position('viewer_id' IN v_policy) = 0
     OR position('auth.uid()' IN v_policy) = 0 THEN
    RAISE EXCEPTION 'RAW_CONNECTION_ROWS_MUST_BE_OWNER_ONLY';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'user_connections'
      AND policyname = 'Authenticated users can view connection counts'
  ) THEN
    RAISE EXCEPTION 'BROAD_CONNECTION_GRAPH_POLICY_MUST_NOT_EXIST';
  END IF;

  SELECT pg_get_functiondef(
    'public.get_public_user_connection_summary(uuid)'::regprocedure
  ) INTO v_summary_definition;

  IF position('connection_rank <= 5' IN v_summary_definition) = 0
     OR position('count(*)' IN lower(v_summary_definition)) = 0 THEN
    RAISE EXCEPTION 'PUBLIC_SUMMARY_MUST_RETURN_COUNT_AND_AT_MOST_FIVE_IDS';
  END IF;

  IF has_function_privilege(
       'anon',
       'public.get_public_user_connection_summary(uuid)',
       'EXECUTE'
     )
     OR NOT has_function_privilege(
       'authenticated',
       'public.get_public_user_connection_summary(uuid)',
       'EXECUTE'
     ) THEN
    RAISE EXCEPTION 'CONNECTION_SUMMARY_EXECUTE_GRANTS_INVALID';
  END IF;

  RAISE NOTICE 'PASS: raw connection edges remain private; profile summary is bounded';
END;
$test$;
