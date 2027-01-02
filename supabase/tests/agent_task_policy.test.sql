\set ON_ERROR_STOP on
DO $test$
DECLARE
  v_count integer;
  v_policy record;
BEGIN
  SELECT count(*) INTO v_count FROM public.agent_task_policies;
  IF v_count <> 6 THEN
    RAISE EXCEPTION 'Expected six seeded task policies, got %', v_count;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.agent_task_policies
    WHERE auto_execute_enabled
       OR NOT (allowed_autonomy_modes @> ARRAY['observe','suggest']::text[])
       OR 'execute_low_risk' = ANY(allowed_autonomy_modes)
  ) THEN
    RAISE EXCEPTION 'Initial policies must remain consultative and non-executing';
  END IF;

  SELECT * INTO v_policy
  FROM public.get_agent_task_policy('notification_draft');
  IF NOT FOUND OR v_policy.enabled IS DISTINCT FROM true
     OR v_policy.max_risk_level <> 'medium'
     OR v_policy.auto_execute_enabled IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Notification policy does not match the conservative baseline';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.get_agent_task_policy('unknown_task')
  ) THEN
    RAISE EXCEPTION 'Unknown task types must not receive a policy';
  END IF;

  IF has_table_privilege('anon', 'public.agent_task_policies', 'SELECT')
     OR has_table_privilege('authenticated', 'public.agent_task_policies', 'SELECT')
     OR has_function_privilege('anon', 'public.get_agent_task_policy(text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.get_agent_task_policy(text)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.get_agent_task_policy(text)', 'EXECUTE')
     OR NOT has_table_privilege('service_role', 'public.agent_task_policies', 'SELECT') THEN
    RAISE EXCEPTION 'Agent policy access is not restricted to service_role';
  END IF;
END;
$test$;
