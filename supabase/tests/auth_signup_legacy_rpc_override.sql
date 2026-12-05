-- Simulate the legacy boolean RPC definition from 20260917170000.
-- The forward migration must restore the stronger confirmed-email invariant.
CREATE OR REPLACE FUNCTION public.sync_user_email_verified(p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.users
  SET email_verified = true,
      updated_at = NOW()
  WHERE id = p_user_id;
  RETURN FOUND;
END;
$$;
