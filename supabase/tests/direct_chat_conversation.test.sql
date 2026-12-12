DO $test$
DECLARE
  v_id uuid;
  v_again uuid;
BEGIN
  -- Historical row using peer_user_id is reused in either participant order.
  INSERT INTO public.conversations (user_id, peer_user_id, title)
  VALUES (
    '00000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000002',
    'Legacy peer'
  )
  RETURNING id INTO v_id;

  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
  v_again := public.get_or_create_conversation(
    '00000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000002'
  );
  IF v_again IS DISTINCT FROM v_id THEN
    RAISE EXCEPTION 'peer_user_id legacy conversation was not reused';
  END IF;

  v_again := public.get_or_create_conversation(
    '00000000-0000-4000-8000-000000000002',
    '00000000-0000-4000-8000-000000000001'
  );
  IF v_again IS DISTINCT FROM v_id THEN
    RAISE EXCEPTION 'reversed participant order created a second conversation';
  END IF;

  -- Historical row using participant_id is also reused.
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000003', true);
  INSERT INTO public.conversations (user_id, participant_id, title)
  VALUES (
    '00000000-0000-4000-8000-000000000003',
    '00000000-0000-4000-8000-000000000004',
    'Legacy participant'
  )
  RETURNING id INTO v_id;

  v_again := public.get_or_create_conversation(
    '00000000-0000-4000-8000-000000000004',
    '00000000-0000-4000-8000-000000000003'
  );
  IF v_again IS DISTINCT FROM v_id THEN
    RAISE EXCEPTION 'participant_id legacy conversation was not reused';
  END IF;

  -- A new pair is stored canonically and subsequent calls return the same ID.
  PERFORM set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000005', true);
  v_id := public.get_or_create_conversation(
    '00000000-0000-4000-8000-000000000005',
    '00000000-0000-4000-8000-000000000006'
  );
  v_again := public.get_or_create_conversation(
    '00000000-0000-4000-8000-000000000006',
    '00000000-0000-4000-8000-000000000005'
  );
  IF v_again IS DISTINCT FROM v_id THEN
    RAISE EXCEPTION 'new conversation was not idempotent';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.conversations
    WHERE id = v_id
      AND user_id = '00000000-0000-4000-8000-000000000005'
      AND participant_id = '00000000-0000-4000-8000-000000000006'
      AND peer_user_id = '00000000-0000-4000-8000-000000000006'
  ) THEN
    RAISE EXCEPTION 'new conversation participants were not stored canonically';
  END IF;
END;
$test$;
