DO $test$
DECLARE
  v_agent_id uuid := gen_random_uuid();
  v_user_id uuid := gen_random_uuid();
  v_spoof_id uuid := gen_random_uuid();
  v_unconfirmed_id uuid := gen_random_uuid();
  v_audit_count integer;
  v_result boolean;
  v_message text;
BEGIN
  INSERT INTO auth.users (id, email, raw_user_meta_data)
  VALUES (v_agent_id, 'agent@example.test', '{"user_type":"agente","full_name":"Agente de teste"}');
  UPDATE public.users SET agent_code = 'ABC123' WHERE id = v_agent_id;

  INSERT INTO auth.users (id, email, raw_user_meta_data)
  VALUES (
    v_user_id,
    'buyer@example.test',
    jsonb_build_object(
      'user_type', 'comprador',
      'full_name', 'Comprador de teste',
      'referred_by_agent_code', 'ABC123',
      'referred_by_agent_id', v_spoof_id::text
    )
  );

  IF (SELECT referred_by_agent_id FROM public.users WHERE id = v_user_id) IS DISTINCT FROM v_agent_id THEN
    RAISE EXCEPTION 'signup trusted client-supplied referral UUID instead of the verified referral code';
  END IF;

  INSERT INTO auth.users (id, email, raw_user_meta_data)
  VALUES (
    v_unconfirmed_id,
    'unconfirmed@example.test',
    jsonb_build_object('user_type', 'comprador', 'referred_by_agent_id', v_agent_id::text)
  );

  IF (SELECT referred_by_agent_id FROM public.users WHERE id = v_unconfirmed_id) IS NOT NULL THEN
    RAISE EXCEPTION 'signup accepted a referral UUID without a referral code';
  END IF;

  SELECT count(*) INTO v_audit_count
  FROM public.audit_logs
  WHERE user_id = v_user_id AND event_type = 'USER_CREATED';

  IF v_audit_count <> 1 THEN
    RAISE EXCEPTION 'signup must emit exactly one USER_CREATED audit event; got %', v_audit_count;
  END IF;

  UPDATE auth.users
  SET email_confirmed_at = now()
  WHERE id = v_user_id;

  IF (SELECT email_verified FROM public.users WHERE id = v_user_id) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'auth email confirmation did not synchronise profile verification';
  END IF;

  SELECT count(*) INTO v_audit_count
  FROM public.audit_logs
  WHERE user_id = v_user_id AND event_type = 'USER_CREATED';

  IF v_audit_count <> 1 THEN
    RAISE EXCEPTION 'email confirmation replayed signup audit event';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', v_user_id::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  SELECT public.sync_user_email_verified(v_user_id) INTO v_result;

  IF v_result IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'verified email sync RPC should return true for the owner';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM set_config('request.jwt.claim.role', '', true);
  BEGIN
    PERFORM public.sync_user_email_verified(v_user_id);
    RAISE EXCEPTION 'anonymous email sync unexpectedly succeeded';
  EXCEPTION
    WHEN SQLSTATE '42501' THEN
      GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
      IF v_message <> 'not authorized' THEN
        RAISE EXCEPTION 'expected not authorized for anonymous caller, got %', v_message;
      END IF;
  END;

  PERFORM set_config('request.jwt.claim.sub', v_unconfirmed_id::text, true);
  PERFORM set_config('request.jwt.claim.role', 'authenticated', true);
  BEGIN
    PERFORM public.sync_user_email_verified(v_unconfirmed_id);
    RAISE EXCEPTION 'unconfirmed email sync unexpectedly succeeded';
  EXCEPTION
    WHEN SQLSTATE '42501' THEN
      GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
      IF v_message <> 'EMAIL_NOT_CONFIRMED' THEN
        RAISE EXCEPTION 'expected EMAIL_NOT_CONFIRMED, got %', v_message;
      END IF;
  END;

  IF pg_get_function_result('public.sync_user_email_verified(uuid)'::regprocedure) <> 'boolean' THEN
    RAISE EXCEPTION 'sync_user_email_verified signature drifted from boolean';
  END IF;

  IF has_function_privilege('authenticated', 'public.handle_new_user()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.handle_user_email_verified()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.sync_user_email_verified(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'internal auth functions expose unintended EXECUTE grants';
  END IF;
END;
$test$;
