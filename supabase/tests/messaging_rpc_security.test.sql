-- Regression contract for SECURITY DEFINER messaging RPCs.
BEGIN;

DO $test$
DECLARE
  v_sender uuid := '51000000-0000-0000-0000-000000000001';
  v_receiver uuid := '51000000-0000-0000-0000-000000000002';
  v_sender_conversation uuid;
  v_receiver_conversation uuid;
  v_message_count integer;
  v_receiver_unread integer;
  v_config text;
  v_error text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc
    WHERE oid = 'public.send_message(uuid,uuid,text,jsonb)'::regprocedure
      AND prosecdef
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_proc
    WHERE oid = 'public.send_message(uuid,uuid,uuid,text)'::regprocedure
      AND prosecdef
  ) THEN
    RAISE EXCEPTION 'SEND_MESSAGE_RPCS_MUST_BE_SECURITY_DEFINER';
  END IF;

  IF has_function_privilege('anon','public.send_message(uuid,uuid,text,jsonb)','EXECUTE')
     OR has_function_privilege('anon','public.send_message(uuid,uuid,uuid,text)','EXECUTE')
     OR NOT has_function_privilege('authenticated','public.send_message(uuid,uuid,text,jsonb)','EXECUTE')
     OR NOT has_function_privilege('authenticated','public.send_message(uuid,uuid,uuid,text)','EXECUTE') THEN
    RAISE EXCEPTION 'SEND_MESSAGE_EXECUTE_GRANTS_INVALID';
  END IF;

  SELECT array_to_string(proconfig, ',') INTO v_config
  FROM pg_proc
  WHERE oid = 'public.send_message(uuid,uuid,text,jsonb)'::regprocedure;
  IF v_config NOT LIKE '%search_path=""%' THEN
    RAISE EXCEPTION 'SEND_MESSAGE_SEARCH_PATH_MUST_BE_EMPTY';
  END IF;

  INSERT INTO auth.users(id,email,created_at,updated_at,raw_user_meta_data,raw_app_meta_data)
  VALUES
    (v_sender,'sender-messaging-test@example.invalid',now(),now(),'{"full_name":"Sender Test"}'::jsonb,'{}'::jsonb),
    (v_receiver,'receiver-messaging-test@example.invalid',now(),now(),'{"full_name":"Receiver Test"}'::jsonb,'{}'::jsonb)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.users(id,full_name)
  VALUES (v_sender,'Sender Test'),(v_receiver,'Receiver Test')
  ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name;

  PERFORM set_config('request.jwt.claim.sub',v_sender::text,true);

  BEGIN
    PERFORM public.send_message(v_receiver,v_sender,'agrilink-e2ee:spoof-attempt'::text,NULL::jsonb);
    RAISE EXCEPTION 'SENDER_SPOOFING_WAS_ACCEPTED';
  EXCEPTION WHEN insufficient_privilege THEN
    GET STACKED DIAGNOSTICS v_error = MESSAGE_TEXT;
    IF v_error <> 'SENDER_MISMATCH' THEN RAISE; END IF;
  END;

  v_sender_conversation := public.send_message(
    v_sender,
    v_receiver,
    'agrilink-e2ee:synthetic-message-ciphertext'::text,
    jsonb_build_array(jsonb_build_object('path','synthetic://message-attachment'))
  );

  IF v_sender_conversation IS NULL THEN
    RAISE EXCEPTION 'SENDER_CONVERSATION_NOT_CREATED';
  END IF;

  SELECT id INTO v_receiver_conversation
  FROM public.conversations
  WHERE user_id = v_receiver AND peer_user_id = v_sender
  LIMIT 1;

  IF v_receiver_conversation IS NULL THEN
    RAISE EXCEPTION 'RECEIVER_CONVERSATION_NOT_CREATED';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.conversations
    WHERE id IN (v_sender_conversation,v_receiver_conversation)
      AND title IS NULL
  ) THEN
    RAISE EXCEPTION 'CONVERSATION_TITLE_MUST_BE_PRESENT';
  END IF;

  SELECT count(*) INTO v_message_count
  FROM public.messages
  WHERE conversation_id = v_sender_conversation
    AND sender_id = v_sender
    AND receiver_id = v_receiver
    AND content = 'agrilink-e2ee:synthetic-message-ciphertext'
    AND files = jsonb_build_array(jsonb_build_object('path','synthetic://message-attachment'));

  IF v_message_count <> 1 THEN
    RAISE EXCEPTION 'MESSAGE_NOT_PERSISTED_WITH_EXPECTED_PARTICIPANTS_AND_ATTACHMENT';
  END IF;

  SELECT unread_count INTO v_receiver_unread
  FROM public.conversations WHERE id = v_receiver_conversation;
  IF COALESCE(v_receiver_unread,0) <> 1 THEN
    RAISE EXCEPTION 'RECEIVER_UNREAD_COUNT_NOT_INCREMENTED';
  END IF;

  PERFORM public.send_message(v_sender,v_receiver,v_sender_conversation,'agrilink-e2ee:second-message-ciphertext'::text);

  SELECT unread_count INTO v_receiver_unread
  FROM public.conversations WHERE id = v_receiver_conversation;
  IF COALESCE(v_receiver_unread,0) <> 2 THEN
    RAISE EXCEPTION 'RECEIVER_UNREAD_COUNT_NOT_INCREMENTED_ON_FOLLOWUP';
  END IF;

  BEGIN
    PERFORM public.send_message(v_sender,v_receiver,v_receiver_conversation,'agrilink-e2ee:wrong-conversation-ciphertext'::text);
    RAISE EXCEPTION 'CROSS_CONVERSATION_SEND_WAS_ACCEPTED';
  EXCEPTION WHEN insufficient_privilege THEN
    GET STACKED DIAGNOSTICS v_error = MESSAGE_TEXT;
    IF v_error <> 'CONVERSATION_FORBIDDEN' THEN RAISE; END IF;
  END;

  RAISE NOTICE 'PASS: sender identity, conversation ownership, attachments, unread counts and function grants';
END;
$test$;

ROLLBACK;
