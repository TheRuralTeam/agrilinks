-- Restore the user-scoped notification RPC used by legacy triggers and
-- trusted server-side workflows. The function was present in the generated
-- database contract but missing from the clean migration replay chain.
BEGIN;

CREATE OR REPLACE FUNCTION public.create_notification(
  p_user_id uuid,
  p_type text,
  p_title text,
  p_message text,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_notification_id uuid;
BEGIN
  IF p_user_id IS NULL
     OR NULLIF(btrim(p_type), '') IS NULL
     OR length(btrim(p_type)) > 80
     OR NULLIF(btrim(p_title), '') IS NULL
     OR length(btrim(p_title)) > 120
     OR NULLIF(btrim(p_message), '') IS NULL
     OR length(btrim(p_message)) > 2000 THEN
    RAISE EXCEPTION 'Invalid notification data'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.notifications (
    user_id,
    type,
    title,
    message,
    metadata
  )
  VALUES (
    p_user_id,
    btrim(p_type),
    btrim(p_title),
    btrim(p_message),
    COALESCE(p_metadata, '{}'::jsonb)
  )
  RETURNING id INTO v_notification_id;

  RETURN v_notification_id;
END;
$function$;

-- Direct RPC access is reserved for trusted server-side callers. SECURITY
-- DEFINER trigger functions can still invoke the helper as its owner.
REVOKE ALL ON FUNCTION public.create_notification(uuid, text, text, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_notification(uuid, text, text, text, jsonb)
  TO service_role;

COMMIT;
