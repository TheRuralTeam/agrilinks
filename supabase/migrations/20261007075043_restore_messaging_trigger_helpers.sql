-- Restore trigger helpers present in production but missing from the
-- tracked clean-replay chain. This must run before the internal-function ACL
-- migration at 20261007075045.
CREATE OR REPLACE FUNCTION public.update_conversation_on_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  UPDATE public.conversations
  SET last_message = NEW.content,
      last_timestamp = now()
  WHERE id = NEW.conversation_id;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.set_message_conversation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NEW.conversation_id IS NULL THEN
    NEW.conversation_id := public.get_or_create_conversation(NEW.sender_id, NEW.receiver_id);
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.update_conversation_on_message() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_message_conversation() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_conversation_on_message() TO postgres, service_role;
GRANT EXECUTE ON FUNCTION public.set_message_conversation() TO postgres, service_role;
