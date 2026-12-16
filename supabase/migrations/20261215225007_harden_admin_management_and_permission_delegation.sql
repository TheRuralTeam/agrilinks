BEGIN;

CREATE OR REPLACE FUNCTION public.admin_promote_subadmin(p_user_id uuid,p_permissions public.admin_permission[])
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_is_root boolean;
  v_permissions public.admin_permission[] := coalesce(p_permissions, ARRAY[]::public.admin_permission[]);
BEGIN
  v_is_root := v_actor IS NOT NULL AND public.is_root_admin(v_actor);
  IF v_actor IS NULL OR NOT public.has_role(v_actor,'admin'::public.app_role)
    OR NOT (v_is_root OR public.has_admin_permission(v_actor,'manage_admins'::public.admin_permission)) THEN
    RAISE EXCEPTION 'ADMIN_MANAGEMENT_REQUIRED' USING ERRCODE='42501';
  END IF;
  IF p_user_id IS NULL OR p_user_id=v_actor THEN RAISE EXCEPTION 'INVALID_ADMIN_TARGET' USING ERRCODE='22023'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.users WHERE id=p_user_id) THEN RAISE EXCEPTION 'USER_NOT_FOUND' USING ERRCODE='P0002'; END IF;
  IF EXISTS(SELECT 1 FROM public.users WHERE id=p_user_id AND (is_root_admin OR is_super_root))
    OR public.has_role(p_user_id,'admin'::public.app_role) THEN
    RAISE EXCEPTION 'TARGET_ALREADY_ADMIN_OR_PRIVILEGED' USING ERRCODE='23505';
  END IF;
  IF NOT v_is_root AND (
    'manage_payments'::public.admin_permission=ANY(v_permissions)
    OR 'manage_admins'::public.admin_permission=ANY(v_permissions)
  ) THEN RAISE EXCEPTION 'ROOT_REQUIRED_FOR_SENSITIVE_PERMISSIONS' USING ERRCODE='42501'; END IF;
  INSERT INTO public.user_roles(user_id,role) VALUES(p_user_id,'admin'::public.app_role)
  ON CONFLICT(user_id,role) DO NOTHING;
  INSERT INTO public.admin_permissions(user_id,permission,granted_by)
  SELECT p_user_id,permission,v_actor FROM unnest(v_permissions) AS permission
  ON CONFLICT(user_id,permission) DO NOTHING;
  INSERT INTO public.audit_logs(user_id,action,event_type,details)
  VALUES(v_actor,'admin.subadmin.promoted','ADMIN_SUBADMIN_PROMOTED',
    jsonb_build_object('target_user_id',p_user_id,'permissions',to_jsonb(v_permissions)));
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_update_subadmin_permissions(p_user_id uuid,p_permissions public.admin_permission[])
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_is_root boolean;
  v_permissions public.admin_permission[] := coalesce(p_permissions, ARRAY[]::public.admin_permission[]);
BEGIN
  v_is_root := v_actor IS NOT NULL AND public.is_root_admin(v_actor);
  IF v_actor IS NULL OR NOT public.has_role(v_actor,'admin'::public.app_role)
    OR NOT (v_is_root OR public.has_admin_permission(v_actor,'manage_admins'::public.admin_permission)) THEN
    RAISE EXCEPTION 'ADMIN_MANAGEMENT_REQUIRED' USING ERRCODE='42501';
  END IF;
  IF p_user_id IS NULL OR p_user_id=v_actor THEN RAISE EXCEPTION 'INVALID_ADMIN_TARGET' USING ERRCODE='22023'; END IF;
  IF NOT public.has_role(p_user_id,'admin'::public.app_role)
    OR EXISTS(SELECT 1 FROM public.users WHERE id=p_user_id AND (is_root_admin OR is_super_root)) THEN
    RAISE EXCEPTION 'TARGET_NOT_DELEGATED_ADMIN' USING ERRCODE='42501';
  END IF;
  IF NOT v_is_root AND (
    'manage_payments'::public.admin_permission=ANY(v_permissions)
    OR 'manage_admins'::public.admin_permission=ANY(v_permissions)
  ) THEN RAISE EXCEPTION 'ROOT_REQUIRED_FOR_SENSITIVE_PERMISSIONS' USING ERRCODE='42501'; END IF;
  DELETE FROM public.admin_permissions
  WHERE user_id=p_user_id AND (v_is_root OR permission NOT IN (
    'manage_payments'::public.admin_permission,'manage_admins'::public.admin_permission
  ));
  INSERT INTO public.admin_permissions(user_id,permission,granted_by)
  SELECT p_user_id,permission,v_actor FROM unnest(v_permissions) AS permission
  ON CONFLICT(user_id,permission) DO UPDATE SET granted_by=EXCLUDED.granted_by,granted_at=now();
  INSERT INTO public.audit_logs(user_id,action,event_type,details)
  VALUES(v_actor,'admin.subadmin.permissions_updated','ADMIN_SUBADMIN_PERMISSIONS_UPDATED',
    jsonb_build_object('target_user_id',p_user_id,'permissions',to_jsonb(v_permissions)));
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_revoke_subadmin(p_user_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_is_root boolean;
BEGIN
  v_is_root := v_actor IS NOT NULL AND public.is_root_admin(v_actor);
  IF v_actor IS NULL OR NOT public.has_role(v_actor,'admin'::public.app_role)
    OR NOT (v_is_root OR public.has_admin_permission(v_actor,'manage_admins'::public.admin_permission)) THEN
    RAISE EXCEPTION 'ADMIN_MANAGEMENT_REQUIRED' USING ERRCODE='42501';
  END IF;
  IF p_user_id IS NULL OR p_user_id=v_actor THEN RAISE EXCEPTION 'INVALID_ADMIN_TARGET' USING ERRCODE='22023'; END IF;
  IF NOT public.has_role(p_user_id,'admin'::public.app_role)
    OR EXISTS(SELECT 1 FROM public.users WHERE id=p_user_id AND (is_root_admin OR is_super_root)) THEN
    RAISE EXCEPTION 'TARGET_NOT_DELEGATED_ADMIN' USING ERRCODE='42501';
  END IF;
  IF NOT v_is_root AND EXISTS(
    SELECT 1 FROM public.admin_permissions WHERE user_id=p_user_id
      AND permission IN ('manage_payments'::public.admin_permission,'manage_admins'::public.admin_permission)
  ) THEN RAISE EXCEPTION 'ROOT_REQUIRED_TO_REVOKE_PRIVILEGED_ADMIN' USING ERRCODE='42501'; END IF;
  DELETE FROM public.admin_permissions WHERE user_id=p_user_id;
  DELETE FROM public.user_roles WHERE user_id=p_user_id AND role='admin'::public.app_role;
  INSERT INTO public.audit_logs(user_id,action,event_type,details)
  VALUES(v_actor,'admin.subadmin.revoked','ADMIN_SUBADMIN_REVOKED',jsonb_build_object('target_user_id',p_user_id));
  RETURN true;
END;
$function$;

DROP POLICY IF EXISTS "Admins can manage all roles" ON public.user_roles;
CREATE POLICY "Admin managers can read all roles" ON public.user_roles FOR SELECT TO authenticated
USING (public.is_root_admin(auth.uid()) OR public.has_admin_permission(auth.uid(),'manage_admins'::public.admin_permission));
CREATE POLICY "Admin managers can grant admin and support roles" ON public.user_roles FOR INSERT TO authenticated
WITH CHECK (role IN ('admin'::public.app_role,'support_agent'::public.app_role)
  AND (public.is_root_admin(auth.uid()) OR public.has_admin_permission(auth.uid(),'manage_admins'::public.admin_permission)));
CREATE POLICY "Admin managers can revoke admin and support roles" ON public.user_roles FOR DELETE TO authenticated
USING (role IN ('admin'::public.app_role,'support_agent'::public.app_role)
  AND (public.is_root_admin(auth.uid()) OR public.has_admin_permission(auth.uid(),'manage_admins'::public.admin_permission)));

DROP POLICY IF EXISTS "Admins can view their own permissions" ON public.admin_permissions;
DROP POLICY IF EXISTS "Root admins can manage all permissions" ON public.admin_permissions;
CREATE POLICY "Users and admin managers can view permissions" ON public.admin_permissions FOR SELECT TO authenticated
USING (auth.uid()=user_id OR public.is_root_admin(auth.uid())
  OR public.has_admin_permission(auth.uid(),'manage_admins'::public.admin_permission));
CREATE POLICY "Root admins can manage all permissions" ON public.admin_permissions FOR ALL TO authenticated
USING (public.is_root_admin(auth.uid())) WITH CHECK (public.is_root_admin(auth.uid()));
CREATE POLICY "Admin managers can grant non-sensitive permissions" ON public.admin_permissions FOR INSERT TO authenticated
WITH CHECK (permission NOT IN ('manage_payments'::public.admin_permission,'manage_admins'::public.admin_permission)
  AND public.has_admin_permission(auth.uid(),'manage_admins'::public.admin_permission));
CREATE POLICY "Admin managers can revoke non-sensitive permissions" ON public.admin_permissions FOR DELETE TO authenticated
USING (permission NOT IN ('manage_payments'::public.admin_permission,'manage_admins'::public.admin_permission)
  AND public.has_admin_permission(auth.uid(),'manage_admins'::public.admin_permission));

CREATE OR REPLACE FUNCTION public.guard_admin_tier_mutations()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
BEGIN
  IF NEW.is_root_admin IS DISTINCT FROM OLD.is_root_admin OR NEW.is_super_root IS DISTINCT FROM OLD.is_super_root THEN
    IF auth.uid() IS NULL OR auth.role()='service_role' THEN RETURN NEW; END IF;
    IF NOT public.is_super_root(auth.uid()) THEN
      RAISE EXCEPTION 'SUPER_ROOT_REQUIRED_FOR_TIER_CHANGE' USING ERRCODE='42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS trg_guard_admin_tier_mutations ON public.users;
CREATE TRIGGER trg_guard_admin_tier_mutations BEFORE UPDATE OF is_root_admin,is_super_root
ON public.users FOR EACH ROW EXECUTE FUNCTION public.guard_admin_tier_mutations();

REVOKE ALL ON FUNCTION public.admin_promote_subadmin(uuid,public.admin_permission[]) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.admin_update_subadmin_permissions(uuid,public.admin_permission[]) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.admin_revoke_subadmin(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_promote_subadmin(uuid,public.admin_permission[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_subadmin_permissions(uuid,public.admin_permission[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_revoke_subadmin(uuid) TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;