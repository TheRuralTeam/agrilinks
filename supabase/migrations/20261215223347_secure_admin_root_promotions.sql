-- Server-side, auditable promotion and demotion of Root Admins.
BEGIN;

CREATE OR REPLACE FUNCTION public.admin_promote_root_admin(p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_super_root(auth.uid()) THEN
    RAISE EXCEPTION 'SUPER_ROOT_REQUIRED' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL OR p_user_id = auth.uid() THEN
    RAISE EXCEPTION 'INVALID_ROOT_ADMIN_TARGET' USING ERRCODE = '22023';
  END IF;
  IF NOT public.has_role(p_user_id, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'TARGET_MUST_ALREADY_BE_ADMIN' USING ERRCODE = '23514';
  END IF;
  UPDATE public.users SET is_root_admin = true, is_super_root = false WHERE id = p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'USER_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  INSERT INTO public.audit_logs(user_id, action, event_type, details)
  VALUES(auth.uid(), 'admin.root.promoted', 'ADMIN_ROOT_PROMOTED',
    jsonb_build_object('target_user_id', p_user_id));
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_promote_super_root(p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_super_root(auth.uid()) THEN
    RAISE EXCEPTION 'SUPER_ROOT_REQUIRED' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL OR p_user_id = auth.uid() THEN
    RAISE EXCEPTION 'INVALID_SUPER_ROOT_TARGET' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.users WHERE id = p_user_id AND is_root_admin IS TRUE
  ) OR NOT public.has_role(p_user_id, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'TARGET_MUST_BE_ROOT_ADMIN' USING ERRCODE = '23514';
  END IF;
  UPDATE public.users SET is_super_root = true WHERE id = p_user_id;
  INSERT INTO public.audit_logs(user_id, action, event_type, details)
  VALUES(auth.uid(), 'admin.super_root.promoted', 'ADMIN_SUPER_ROOT_PROMOTED',
    jsonb_build_object('target_user_id', p_user_id));
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_demote_root_admin(p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_super_root(auth.uid()) THEN
    RAISE EXCEPTION 'SUPER_ROOT_REQUIRED' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL OR p_user_id = auth.uid() THEN
    RAISE EXCEPTION 'INVALID_ROOT_ADMIN_TARGET' USING ERRCODE = '22023';
  END IF;
  UPDATE public.users
  SET is_root_admin = false, is_super_root = false
  WHERE id = p_user_id AND is_root_admin IS TRUE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ROOT_ADMIN_NOT_FOUND' USING ERRCODE = 'P0002'; END IF;
  INSERT INTO public.audit_logs(user_id, action, event_type, details)
  VALUES(auth.uid(), 'admin.root.demoted', 'ADMIN_ROOT_DEMOTED',
    jsonb_build_object('target_user_id', p_user_id));
  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_promote_root_admin(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_promote_super_root(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_demote_root_admin(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_promote_root_admin(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_promote_super_root(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_demote_root_admin(uuid) TO authenticated;

COMMIT;