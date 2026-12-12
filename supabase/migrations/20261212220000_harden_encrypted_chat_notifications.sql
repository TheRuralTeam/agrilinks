-- Keep encrypted chat payloads out of conversation previews and push notifications.
-- Unread counts are calculated for the authenticated recipient, never shared between participants.

CREATE OR REPLACE FUNCTION public.notify_message_sent()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_sender_name text;
BEGIN
  SELECT full_name INTO v_sender_name
  FROM public.users
  WHERE id = NEW.sender_id;

  PERFORM public.create_notification(
    NEW.receiver_id,
    'message',
    'Nova mensagem de ' || COALESCE(v_sender_name, 'Utilizador'),
    'Recebeste uma nova mensagem. Abre a conversa para responder.',
    jsonb_build_object(
      'message_id', NEW.id,
      'sender_id', NEW.sender_id,
      'sender_name', v_sender_name,
      'conversation_id', NEW.conversation_id
    )
  );

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_conversation_on_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
BEGIN
  UPDATE public.conversations
  SET last_message = '🔒 Mensagem encriptada',
      last_timestamp = COALESCE(NEW.created_at, now())
  WHERE id = NEW.conversation_id;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_my_unread_message_counts()
RETURNS TABLE(conversation_id uuid, unread_count bigint)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $function$
  SELECT m.conversation_id, count(*)::bigint
  FROM public.messages AS m
  WHERE m.receiver_id = auth.uid()
    AND m.read IS FALSE
    AND m.conversation_id IS NOT NULL
  GROUP BY m.conversation_id;
$function$;

REVOKE ALL ON FUNCTION public.get_my_unread_message_counts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_unread_message_counts() TO authenticated;

DO $$
DECLARE
  v_notify_definition text;
  v_preview_definition text;
BEGIN
  SELECT pg_get_functiondef('public.notify_message_sent()'::regprocedure) INTO v_notify_definition;
  SELECT pg_get_functiondef('public.update_conversation_on_message()'::regprocedure) INTO v_preview_definition;

  IF position('NEW.content' IN v_notify_definition) > 0 THEN
    RAISE EXCEPTION 'Chat notification must not read encrypted message content';
  END IF;
  IF position('NEW.content' IN v_preview_definition) > 0 THEN
    RAISE EXCEPTION 'Conversation preview must not persist encrypted message content';
  END IF;
  IF has_function_privilege('anon', 'public.get_my_unread_message_counts()', 'EXECUTE') THEN
    RAISE EXCEPTION 'Unread message count RPC must not be executable by anon';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.get_my_unread_message_counts()', 'EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated users must be able to read their own unread message counts';
  END IF;
END $$;
