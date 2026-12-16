BEGIN;

CREATE OR REPLACE FUNCTION public.admin_promote_root_admin(p_user_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_super_root(auth.uid()) THEN RAISE EXCEPTION 'SUPER_ROOT_REQUIRED' USING ERRCODE='42501'; END IF;
  IF p_user_id IS NULL OR p_user_id=auth.uid() THEN RAISE EXCEPTION 'INVALID_ROOT_ADMIN_TARGET' USING ERRCODE='22023'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=p_user_id AND role='admin'::public.app_role) THEN
    RAISE EXCEPTION 'TARGET_MUST_ALREADY_BE_ADMIN' USING ERRCODE='23514';
  END IF;
  UPDATE public.users SET is_root_admin=true,is_super_root=false WHERE id=p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'USER_NOT_FOUND' USING ERRCODE='P0002'; END IF;
  INSERT INTO public.audit_logs(user_id,action,event_type,details)
  VALUES(auth.uid(),'admin.root.promoted','ADMIN_ROOT_PROMOTED',jsonb_build_object('target_user_id',p_user_id));
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_promote_super_root(p_user_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_super_root(auth.uid()) THEN RAISE EXCEPTION 'SUPER_ROOT_REQUIRED' USING ERRCODE='42501'; END IF;
  IF p_user_id IS NULL OR p_user_id=auth.uid() THEN RAISE EXCEPTION 'INVALID_SUPER_ROOT_TARGET' USING ERRCODE='22023'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.users WHERE id=p_user_id AND is_root_admin IS TRUE)
    OR NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=p_user_id AND role='admin'::public.app_role) THEN
    RAISE EXCEPTION 'TARGET_MUST_BE_ROOT_ADMIN' USING ERRCODE='23514';
  END IF;
  UPDATE public.users SET is_super_root=true WHERE id=p_user_id;
  INSERT INTO public.audit_logs(user_id,action,event_type,details)
  VALUES(auth.uid(),'admin.super_root.promoted','ADMIN_SUPER_ROOT_PROMOTED',jsonb_build_object('target_user_id',p_user_id));
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_promote_subadmin(p_user_id uuid,p_permissions public.admin_permission[])
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_is_root boolean;
  v_permissions public.admin_permission[] := coalesce(p_permissions,ARRAY[]::public.admin_permission[]);
BEGIN
  v_is_root := v_actor IS NOT NULL AND public.is_root_admin(v_actor);
  IF v_actor IS NULL OR NOT public.has_role(v_actor,'admin'::public.app_role)
    OR NOT (v_is_root OR public.has_admin_permission(v_actor,'manage_admins'::public.admin_permission)) THEN RAISE EXCEPTION 'ADMIN_MANAGEMENT_REQUIRED' USING ERRCODE='42501'; END IF;
  IF p_user_id IS NULL OR p_user_id=v_actor THEN RAISE EXCEPTION 'INVALID_ADMIN_TARGET' USING ERRCODE='22023'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.users WHERE id=p_user_id) THEN RAISE EXCEPTION 'USER_NOT_FOUND' USING ERRCODE='P0002'; END IF;
  IF EXISTS(SELECT 1 FROM public.users WHERE id=p_user_id AND (is_root_admin OR is_super_root))
    OR EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=p_user_id AND role='admin'::public.app_role) THEN RAISE EXCEPTION 'TARGET_ALREADY_ADMIN_OR_PRIVILEGED' USING ERRCODE='23505'; END IF;
  IF NOT v_is_root AND ('manage_payments'::public.admin_permission=ANY(v_permissions) OR 'manage_admins'::public.admin_permission=ANY(v_permissions)) THEN RAISE EXCEPTION 'ROOT_REQUIRED_FOR_SENSITIVE_PERMISSIONS' USING ERRCODE='42501'; END IF;
  INSERT INTO public.user_roles(user_id,role) VALUES(p_user_id,'admin'::public.app_role) ON CONFLICT(user_id,role) DO NOTHING;
  INSERT INTO public.admin_permissions(user_id,permission,granted_by)
  SELECT p_user_id,perm.permission,v_actor FROM unnest(v_permissions) AS perm(permission)
  ON CONFLICT(user_id,permission) DO NOTHING;
  INSERT INTO public.audit_logs(user_id,action,event_type,details)
  VALUES(v_actor,'admin.subadmin.promoted','ADMIN_SUBADMIN_PROMOTED',jsonb_build_object('target_user_id',p_user_id,'permissions',to_jsonb(v_permissions)));
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_update_subadmin_permissions(p_user_id uuid,p_permissions public.admin_permission[])
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_is_root boolean;
  v_permissions public.admin_permission[] := coalesce(p_permissions,ARRAY[]::public.admin_permission[]);
BEGIN
  v_is_root := v_actor IS NOT NULL AND public.is_root_admin(v_actor);
  IF v_actor IS NULL OR NOT public.has_role(v_actor,'admin'::public.app_role)
    OR NOT (v_is_root OR public.has_admin_permission(v_actor,'manage_admins'::public.admin_permission)) THEN RAISE EXCEPTION 'ADMIN_MANAGEMENT_REQUIRED' USING ERRCODE='42501'; END IF;
  IF p_user_id IS NULL OR p_user_id=v_actor THEN RAISE EXCEPTION 'INVALID_ADMIN_TARGET' USING ERRCODE='22023'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=p_user_id AND role='admin'::public.app_role)
    OR EXISTS(SELECT 1 FROM public.users WHERE id=p_user_id AND (is_root_admin OR is_super_root)) THEN RAISE EXCEPTION 'TARGET_NOT_DELEGATED_ADMIN' USING ERRCODE='42501'; END IF;
  IF NOT v_is_root AND ('manage_payments'::public.admin_permission=ANY(v_permissions) OR 'manage_admins'::public.admin_permission=ANY(v_permissions)) THEN RAISE EXCEPTION 'ROOT_REQUIRED_FOR_SENSITIVE_PERMISSIONS' USING ERRCODE='42501'; END IF;
  DELETE FROM public.admin_permissions WHERE user_id=p_user_id AND (v_is_root OR permission NOT IN ('manage_payments'::public.admin_permission,'manage_admins'::public.admin_permission));
  INSERT INTO public.admin_permissions(user_id,permission,granted_by)
  SELECT p_user_id,perm.permission,v_actor FROM unnest(v_permissions) AS perm(permission)
  ON CONFLICT(user_id,permission) DO UPDATE SET granted_by=EXCLUDED.granted_by,granted_at=now();
  INSERT INTO public.audit_logs(user_id,action,event_type,details)
  VALUES(v_actor,'admin.subadmin.permissions_updated','ADMIN_SUBADMIN_PERMISSIONS_UPDATED',jsonb_build_object('target_user_id',p_user_id,'permissions',to_jsonb(v_permissions)));
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_revoke_subadmin(p_user_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE v_actor uuid := auth.uid(); v_is_root boolean;
BEGIN
  v_is_root := v_actor IS NOT NULL AND public.is_root_admin(v_actor);
  IF v_actor IS NULL OR NOT public.has_role(v_actor,'admin'::public.app_role)
    OR NOT (v_is_root OR public.has_admin_permission(v_actor,'manage_admins'::public.admin_permission)) THEN RAISE EXCEPTION 'ADMIN_MANAGEMENT_REQUIRED' USING ERRCODE='42501'; END IF;
  IF p_user_id IS NULL OR p_user_id=v_actor THEN RAISE EXCEPTION 'INVALID_ADMIN_TARGET' USING ERRCODE='22023'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=p_user_id AND role='admin'::public.app_role)
    OR EXISTS(SELECT 1 FROM public.users WHERE id=p_user_id AND (is_root_admin OR is_super_root)) THEN RAISE EXCEPTION 'TARGET_NOT_DELEGATED_ADMIN' USING ERRCODE='42501'; END IF;
  IF NOT v_is_root AND EXISTS(SELECT 1 FROM public.admin_permissions WHERE user_id=p_user_id AND permission IN ('manage_payments'::public.admin_permission,'manage_admins'::public.admin_permission)) THEN
    RAISE EXCEPTION 'ROOT_REQUIRED_TO_REVOKE_PRIVILEGED_ADMIN' USING ERRCODE='42501';
  END IF;
  DELETE FROM public.admin_permissions WHERE user_id=p_user_id;
  DELETE FROM public.user_roles WHERE user_id=p_user_id AND role='admin'::public.app_role;
  INSERT INTO public.audit_logs(user_id,action,event_type,details)
  VALUES(v_actor,'admin.subadmin.revoked','ADMIN_SUBADMIN_REVOKED',jsonb_build_object('target_user_id',p_user_id));
  RETURN true;
END;
$function$;

COMMIT;