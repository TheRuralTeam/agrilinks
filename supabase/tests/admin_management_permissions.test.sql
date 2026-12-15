-- Contract tests for delegated admin management and privilege boundaries.
DO $$
DECLARE
  v_policy_count integer;
BEGIN
  IF has_function_privilege('anon', 'public.admin_promote_subadmin(uuid,public.admin_permission[])', 'EXECUTE')
    OR has_function_privilege('anon', 'public.admin_update_subadmin_permissions(uuid,public.admin_permission[])', 'EXECUTE')
    OR has_function_privilege('anon', 'public.admin_revoke_subadmin(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous role must not execute admin management RPCs';
  END IF;

  IF NOT has_function_privilege('authenticated', 'public.admin_promote_subadmin(uuid,public.admin_permission[])', 'EXECUTE')
    OR NOT has_function_privilege('authenticated', 'public.admin_update_subadmin_permissions(uuid,public.admin_permission[])', 'EXECUTE')
    OR NOT has_function_privilege('authenticated', 'public.admin_revoke_subadmin(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated role is missing admin management RPC grants';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'user_roles'
      AND policyname = 'Admins can manage all roles'
  ) THEN
    RAISE EXCEPTION 'Overly broad admin role policy must remain removed';
  END IF;

  SELECT count(*) INTO v_policy_count
  FROM pg_policies
  WHERE schemaname = 'public' AND tablename = 'admin_permissions'
    AND policyname IN (
      'Users and admin managers can view permissions',
      'Root admins can manage all permissions',
      'Admin managers can grant non-sensitive permissions',
      'Admin managers can revoke non-sensitive permissions'
    );
  IF v_policy_count <> 4 THEN
    RAISE EXCEPTION 'Admin permission delegation policies are incomplete';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.users'::regclass
      AND tgname = 'trg_guard_admin_tier_mutations'
      AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'Root/Super Root tier mutation guard is missing';
  END IF;

  IF position('perm.permission' IN pg_get_functiondef('public.admin_promote_subadmin(uuid,public.admin_permission[])'::regprocedure)) = 0
    OR position('perm.permission' IN pg_get_functiondef('public.admin_update_subadmin_permissions(uuid,public.admin_permission[])'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'Admin permission array expansion is malformed';
  END IF;

  IF position('FROM public.user_roles' IN pg_get_functiondef('public.admin_promote_root_admin(uuid)'::regprocedure)) = 0
    OR position('FROM public.user_roles' IN pg_get_functiondef('public.admin_promote_super_root(uuid)'::regprocedure)) = 0
    OR position('FROM public.user_roles' IN pg_get_functiondef('public.admin_update_subadmin_permissions(uuid,public.admin_permission[])'::regprocedure)) = 0
    OR position('FROM public.user_roles' IN pg_get_functiondef('public.admin_revoke_subadmin(uuid)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'Admin RPCs must verify target roles from the roles table, not the caller-scoped has_role helper';
  END IF;
END;
$$;
