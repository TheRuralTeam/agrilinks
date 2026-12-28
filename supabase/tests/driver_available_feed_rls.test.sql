DO $test$
DECLARE
  v_count integer;
  v_visible uuid[];
BEGIN
  IF has_function_privilege('anon','private.freight_load_preorder_is_accepted_for_driver_feed(uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'anon can execute the private feed helper';
  END IF;
  IF NOT has_function_privilege('authenticated','private.freight_load_preorder_is_accepted_for_driver_feed(uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'authenticated cannot execute the private feed helper';
  END IF;
  IF has_function_privilege('authenticated','public.submit_freight_load_proposal(uuid,uuid,numeric)','EXECUTE') THEN
    RAISE EXCEPTION 'legacy freight proposal RPC remains executable';
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='driver_available_freight_loads' AND column_name='qr_token'
  ) THEN
    RAISE EXCEPTION 'QR token is exposed by driver feed view';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_class c
    WHERE c.oid='public.driver_available_freight_loads'::regclass
      AND c.reloptions @> ARRAY['security_invoker=true']
  ) THEN
    RAISE EXCEPTION 'driver feed view must use security_invoker';
  END IF;

  PERFORM set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
  SET LOCAL ROLE authenticated;
  SELECT array_agg(id ORDER BY id) INTO v_visible FROM public.driver_available_freight_loads;
  IF v_visible IS DISTINCT FROM ARRAY['40000000-0000-4000-8000-000000000001'::uuid] THEN
    RAISE EXCEPTION 'unexpected driver feed rows: %',v_visible;
  END IF;
  SELECT count(*) INTO v_count FROM public.pre_orders;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'driver can read private preorders: % rows',v_count;
  END IF;
END;
$test$;
