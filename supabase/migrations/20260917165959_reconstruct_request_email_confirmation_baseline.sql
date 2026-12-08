-- Reconstructed compatibility baseline for the production RPC
-- public.request_email_confirmation(text).
--
-- The function exists in the production catalog, but its original CREATE
-- FUNCTION migration is absent from the local replay sequence. This restores
-- the production definition before 20260917170000_auth_rpc_hardening.sql
-- revokes client-facing execution. Definition and security attributes were
-- read from the production catalog; no production data is seeded or changed.

CREATE OR REPLACE FUNCTION public.request_email_confirmation(user_email text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_user_id UUID;
  v_is_verified BOOLEAN;
BEGIN
  SELECT id, email_verified
  INTO v_user_id, v_is_verified
  FROM public.users
  WHERE email = user_email
  LIMIT 1;

  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object('error', 'Usuário não encontrado');
  END IF;

  IF v_is_verified THEN
    RETURN jsonb_build_object('error', 'Email já verificado');
  END IF;

  INSERT INTO public.audit_logs (
    event_type,
    user_email,
    user_id,
    details,
    action
  )
  VALUES (
    'CONFIRMATION_EMAIL_REQUESTED',
    user_email,
    v_user_id,
    jsonb_build_object('requested_at', NOW()),
    'CONFIRMATION_EMAIL_REQUESTED'
  );

  RETURN jsonb_build_object(
    'success', true,
    'message', 'Solicitação registrada. Use o painel do Supabase para reenviar o email.'
  );
END;
$function$;

-- Match the production ACL. The following auth hardening migration also
-- revokes PUBLIC, anon and authenticated explicitly.
REVOKE ALL ON FUNCTION public.request_email_confirmation(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_email_confirmation(text)
  TO service_role;
