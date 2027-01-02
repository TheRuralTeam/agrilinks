\set ON_ERROR_STOP on
DO $acl$
BEGIN
  IF NOT has_table_privilege('service_role', 'public.product_image_preflight_audits', 'INSERT')
     OR has_table_privilege('anon', 'public.product_image_preflight_audits', 'SELECT')
     OR has_table_privilege('authenticated', 'public.product_image_preflight_audits', 'SELECT')
     OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.product_image_preflight_audits'::regclass) THEN
    RAISE EXCEPTION 'Product image audit table ACL/RLS is not correctly restricted';
  END IF;
END;
$acl$;

SET ROLE service_role;
INSERT INTO public.product_image_preflight_audits(
  request_id, owner_id, storage_path, integrity_status, image_format,
  width, height, byte_length, sha256
) VALUES (
  '10000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001/20000000-0000-4000-8000-000000000001.jpg',
  'passed', 'jpeg', 1200, 800, 2048, repeat('a', 64)
);

DO $constraints$
BEGIN
  BEGIN
    INSERT INTO public.product_image_preflight_audits(
      request_id, owner_id, storage_path, integrity_status, semantic_status
    ) VALUES (
      '10000000-0000-4000-8000-000000000002',
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000001/30000000-0000-4000-8000-000000000001.jpg',
      'passed', 'passed'
    );
    RAISE EXCEPTION 'Semantic status must remain not_evaluated';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;
  BEGIN
    INSERT INTO public.product_image_preflight_audits(
      request_id, owner_id, storage_path, integrity_status, failure_code
    ) VALUES (
      '10000000-0000-4000-8000-000000000003',
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000001/40000000-0000-4000-8000-000000000001.jpg',
      'passed', 'INVALID_IMAGE'
    );
    RAISE EXCEPTION 'Passed record must include complete inspection evidence';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;
END;
$constraints$;
RESET ROLE;

DO $persisted$
BEGIN
  IF (SELECT count(*) FROM public.product_image_preflight_audits) <> 1 THEN
    RAISE EXCEPTION 'Expected one persisted image integrity audit record';
  END IF;
  IF (SELECT semantic_status FROM public.product_image_preflight_audits LIMIT 1) <> 'not_evaluated' THEN
    RAISE EXCEPTION 'Semantic classification must not be inferred from integrity checks';
  END IF;
END;
$persisted$;
