-- The historical 20260917170000 migration restores a weaker boolean RPC.
-- Reassert the trust boundary after all legacy auth hardening migrations:
-- only auth.users.email_confirmed_at can establish verified email state.
CREATE OR REPLACE FUNCTION public.sync_user_email_verified(p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_confirmed boolean;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND auth.uid() IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'not authorized' USING ERRCODE = '42501';
  END IF;

  SELECT (email_confirmed_at IS NOT NULL)
  INTO v_confirmed
  FROM auth.users
  WHERE id = p_user_id;

  IF COALESCE(v_confirmed, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'EMAIL_NOT_CONFIRMED' USING ERRCODE = '42501';
  END IF;

  UPDATE public.users
  SET email_verified = true,
      updated_at = NOW()
  WHERE id = p_user_id;

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_user_email_verified(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_user_email_verified(uuid) TO authenticated, service_role;
