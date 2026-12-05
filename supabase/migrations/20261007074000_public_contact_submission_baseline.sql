-- Create the public contact RPC before the following migration grants
-- anonymous execution. The function is rate-limited and writes through a
-- SECURITY DEFINER boundary; direct table INSERT remains unavailable.
CREATE OR REPLACE FUNCTION public.submit_public_contact(
  p_name text,
  p_email text,
  p_phone text,
  p_message text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_name text := btrim(coalesce(p_name, ''));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_message text := btrim(coalesce(p_message, ''));
  v_user_id uuid := auth.uid();
  v_id uuid;
  v_headers jsonb;
  v_ip text;
  v_bucket text;
  v_now timestamptz := now();
  v_count integer;
BEGIN
  IF length(v_name) < 2 OR length(v_name) > 120 THEN
    RAISE EXCEPTION 'CONTACT_NAME_INVALID' USING ERRCODE = '22023';
  END IF;

  IF v_email !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$' OR length(v_email) > 254 THEN
    RAISE EXCEPTION 'CONTACT_EMAIL_INVALID' USING ERRCODE = '22023';
  END IF;

  IF length(v_message) < 5 OR length(v_message) > 5000 THEN
    RAISE EXCEPTION 'CONTACT_MESSAGE_INVALID' USING ERRCODE = '22023';
  END IF;

  IF v_phone IS NOT NULL AND length(v_phone) > 40 THEN
    RAISE EXCEPTION 'CONTACT_PHONE_INVALID' USING ERRCODE = '22023';
  END IF;

  BEGIN
    v_headers := nullif(current_setting('request.headers', true), '')::jsonb;
  EXCEPTION WHEN others THEN
    v_headers := NULL;
  END;

  v_ip := coalesce(
    nullif(btrim(v_headers->>'cf-connecting-ip'), ''),
    nullif(btrim(split_part(coalesce(v_headers->>'x-forwarded-for', ''), ',', 1)), ''),
    nullif(btrim(v_headers->>'x-real-ip'), '')
  );

  v_bucket := 'contact:ip:' || md5(coalesce(nullif(btrim(v_ip), ''), 'unknown'));

  INSERT INTO public.api_rate_limits(bucket_key, window_started, request_count, updated_at)
  VALUES (v_bucket, v_now, 1, v_now)
  ON CONFLICT (bucket_key) DO UPDATE SET
    request_count = CASE
      WHEN public.api_rate_limits.window_started <= v_now - interval '15 minutes' THEN 1
      ELSE public.api_rate_limits.request_count + 1
    END,
    window_started = CASE
      WHEN public.api_rate_limits.window_started <= v_now - interval '15 minutes' THEN v_now
      ELSE public.api_rate_limits.window_started
    END,
    updated_at = v_now
  RETURNING request_count INTO v_count;

  IF v_count > 10 THEN
    RAISE EXCEPTION 'CONTACT_RATE_LIMITED' USING ERRCODE = '42900';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.support_messages
    WHERE lower(email) = v_email AND created_at > v_now - interval '10 minutes'
  ) THEN
    RAISE EXCEPTION 'CONTACT_RATE_LIMITED' USING ERRCODE = '42900';
  END IF;

  INSERT INTO public.support_messages(user_id, name, email, phone, message, status)
  VALUES (v_user_id, v_name, v_email, v_phone, v_message, 'pendente')
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.submit_public_contact(text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_public_contact(text,text,text,text)
  TO anon, authenticated, service_role;
