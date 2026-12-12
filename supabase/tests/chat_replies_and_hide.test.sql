\set ON_ERROR_STOP on
-- Reply references may only target messages in the same conversation.
INSERT INTO public.messages(conversation_id,sender_id,receiver_id,content,reply_to_message_id)
VALUES ('10000000-0000-4000-8000-000000000001',
 '00000000-0000-4000-8000-000000000002',
 '00000000-0000-4000-8000-000000000001',
 'agrilink-e2ee:reply',
 '20000000-0000-4000-8000-000000000001');

DO $$
BEGIN
  BEGIN
    INSERT INTO public.messages(conversation_id,sender_id,receiver_id,content,reply_to_message_id)
    VALUES ('10000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002',
      '00000000-0000-4000-8000-000000000001',
      'agrilink-e2ee:invalid-reply',
      '20000000-0000-4000-8000-000000000002');
    RAISE EXCEPTION 'cross-conversation reply unexpectedly succeeded';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;
END;
$$;

-- The old permissive policy must not survive, otherwise PostgreSQL OR-combines it
-- with the new hide-aware policy and hidden messages remain visible.
DO $policy_check$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'messages'
      AND policyname = 'Usuários podem ver mensagens enviadas ou recebidas'
  ) THEN
    RAISE EXCEPTION 'legacy permissive SELECT policy still exists';
  END IF;
END;
$policy_check$;

-- A user can hide a message from their own view; the other participant retains it.
SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',false);
SET ROLE authenticated;
DO $$
DECLARE visible_before integer; visible_after integer;
BEGIN
  SELECT count(*) INTO visible_before FROM public.messages
    WHERE id='20000000-0000-4000-8000-000000000001';
  IF visible_before <> 1 THEN RAISE EXCEPTION 'recipient could not initially read message'; END IF;
  IF NOT public.hide_chat_message_for_me('20000000-0000-4000-8000-000000000001') THEN
    RAISE EXCEPTION 'hide RPC did not confirm success';
  END IF;
  SELECT count(*) INTO visible_after FROM public.messages
    WHERE id='20000000-0000-4000-8000-000000000001';
  IF visible_after <> 0 THEN RAISE EXCEPTION 'hidden message remains visible to actor'; END IF;
END;
$$;
RESET ROLE;

SELECT set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',false);
SET ROLE authenticated;
DO $$
DECLARE visible_count integer;
BEGIN
  SELECT count(*) INTO visible_count FROM public.messages
    WHERE id='20000000-0000-4000-8000-000000000001';
  IF visible_count <> 1 THEN RAISE EXCEPTION 'hide-for-me incorrectly removed message for sender'; END IF;
  IF has_function_privilege('anon','public.hide_chat_message_for_me(uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'anonymous role must not execute hide RPC';
  END IF;
END;
$$;
RESET ROLE;
