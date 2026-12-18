DO $test$
DECLARE
  v_rls boolean;
  v_bucket_private boolean;
  v_review_definition text;
  v_guard_definition text;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='driver_licenses'
      AND column_name IN ('front_document_path','back_document_path','review_notes','submitted_at')
    GROUP BY table_name HAVING count(*)=4
  ) THEN
    RAISE EXCEPTION 'Driving licence evidence/review columns are incomplete';
  END IF;

  SELECT c.relrowsecurity INTO v_rls
  FROM pg_class c WHERE c.oid='public.driver_license_reviews'::regclass;
  IF v_rls IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Driving licence review history must enforce RLS';
  END IF;

  IF NOT has_table_privilege('authenticated','public.driver_license_reviews','SELECT')
    OR has_table_privilege('authenticated','public.driver_license_reviews','INSERT')
    OR has_table_privilege('authenticated','public.driver_license_reviews','UPDATE')
    OR has_table_privilege('authenticated','public.driver_license_reviews','DELETE')
    OR has_table_privilege('anon','public.driver_license_reviews','SELECT') THEN
    RAISE EXCEPTION 'Driving licence review history must be read-only for authenticated users and closed to anon';
  END IF;

  IF NOT has_function_privilege('authenticated','public.admin_review_driver_license(uuid,text,text)','EXECUTE')
    OR has_function_privilege('anon','public.admin_review_driver_license(uuid,text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'Driving licence review RPC grants are not restricted';
  END IF;

  IF NOT has_function_privilege('authenticated','private.can_manage_driver_compliance()','EXECUTE')
    OR has_function_privilege('anon','private.can_manage_driver_compliance()','EXECUTE') THEN
    RAISE EXCEPTION 'Driver compliance permission helper grants are not restricted';
  END IF;

  SELECT pg_get_functiondef('public.admin_review_driver_license(uuid,text,text)'::regprocedure)
  INTO v_review_definition;
  IF position('front_document_path' IN v_review_definition)=0
    OR position('back_document_path' IN v_review_definition)=0
    OR position('current_date' IN v_review_definition)=0
    OR position('driver_license_reviews' IN v_review_definition)=0
    OR position('FOR UPDATE' IN upper(v_review_definition))=0 THEN
    RAISE EXCEPTION 'Driving licence RPC is missing document, expiry, locking or audit guards';
  END IF;

  SELECT pg_get_functiondef('public.protect_driver_license_review_fields()'::regprocedure)
  INTO v_guard_definition;
  IF position('app.driver_license_review_rpc' IN v_guard_definition)=0 THEN
    RAISE EXCEPTION 'Driving licence review state must be changed only inside the audited RPC';
  END IF;
  IF position('v_previous_rpc_setting' IN v_review_definition)=0
    OR position('set_config(''app.driver_license_review_rpc'', v_previous_rpc_setting, true)' IN v_review_definition)=0 THEN
    RAISE EXCEPTION 'Driving licence review bypass must be restored before the RPC returns';
  END IF;

  -- Storage policies are intentionally consolidated by command/role. Validate
  -- the effective predicates, not the retired pre-consolidation policy names.
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies p
    WHERE p.schemaname='storage' AND p.tablename='objects'
      AND p.policyname='storage_objects_select_authenticated_consolidated'
      AND p.cmd='SELECT' AND 'authenticated'=ANY(p.roles)
      AND position('driver-vehicle-documents' IN coalesce(p.qual,'')) > 0
      AND position('license' IN coalesce(p.qual,'')) > 0
      AND position('can_manage_driver_compliance' IN coalesce(p.qual,'')) > 0
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_policies p
    WHERE p.schemaname='storage' AND p.tablename='objects'
      AND p.policyname='storage_objects_insert_authenticated_consolidated'
      AND p.cmd='INSERT' AND 'authenticated'=ANY(p.roles)
      AND position('driver-vehicle-documents' IN coalesce(p.with_check,'')) > 0
      AND position('license' IN coalesce(p.with_check,'')) > 0
      AND position('application/pdf' IN coalesce(p.with_check,'')) > 0
      AND position('motorista' IN coalesce(p.with_check,'')) > 0
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_policies p
    WHERE p.schemaname='storage' AND p.tablename='objects'
      AND p.policyname='storage_objects_delete_authenticated_consolidated'
      AND p.cmd='DELETE' AND 'authenticated'=ANY(p.roles)
      AND position('driver-vehicle-documents' IN coalesce(p.qual,'')) > 0
      AND position('license' IN coalesce(p.qual,'')) > 0
      AND position('driver_licenses' IN coalesce(p.qual,'')) > 0
  ) THEN
    RAISE EXCEPTION 'Consolidated private driving licence Storage predicates are incomplete';
  END IF;

  SELECT (
    b.public = false
    AND b.file_size_limit = 10485760
    AND b.allowed_mime_types @> ARRAY['application/pdf','image/jpeg','image/png','image/webp']::text[]
  ) INTO v_bucket_private
  FROM storage.buckets b WHERE b.id='driver-vehicle-documents';
  IF v_bucket_private IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Driver document bucket must be private, limited to 10 MB and restricted to approved MIME types';
  END IF;
END;
$test$;
