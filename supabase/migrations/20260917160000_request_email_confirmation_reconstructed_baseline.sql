-- Reconstructed baseline for the legacy email-confirmation RPC.
--
-- Recovery provenance:
-- The linked Supabase catalog contains public.request_email_confirmation(text),
-- but no CREATE FUNCTION migration exists in the repository. The immediately
-- following 20260917170000_auth_rpc_hardening.sql revokes this function's
-- PUBLIC/anon/authenticated execution privileges, so it must exist first.
-- The body below is reconstructed from pg_get_functiondef on the linked
-- project; this is not claimed to be the original historical migration.

CREATE OR REPLACE FUNCTION public.request_email_confirmation(user_email text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_user_id uuid;
  v_is_verified boolean;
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
