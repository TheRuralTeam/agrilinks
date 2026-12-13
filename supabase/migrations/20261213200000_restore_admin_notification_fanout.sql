-- Restore the server-side admin notification fan-out used by product and
-- sourcing triggers. The helper was referenced by historical migrations and
-- generated client types, but its definition was missing from the replay chain.
BEGIN;

CREATE OR REPLACE FUNCTION public.create_admin_notifications(
  p_type text,
  p_title text,
  p_message text,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF NULLIF(btrim(p_type), '') IS NULL
     OR length(btrim(p_type)) > 80
     OR NULLIF(btrim(p_title), '') IS NULL
     OR length(btrim(p_title)) > 120
     OR NULLIF(btrim(p_message), '') IS NULL
     OR length(btrim(p_message)) > 2000 THEN
    RAISE EXCEPTION 'Invalid admin notification data'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.notifications (
    user_id,
    type,
    title,
    message,
    metadata
  )
  SELECT DISTINCT
    user_role.user_id,
    btrim(p_type),
    btrim(p_title),
    btrim(p_message),
    COALESCE(p_metadata, '{}'::jsonb)
  FROM public.user_roles AS user_role
  WHERE user_role.role = 'admin'::public.app_role;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_admin_notifications(text, text, text, jsonb)
  FROM PUBLIC, anon, authenticated;

COMMIT;
