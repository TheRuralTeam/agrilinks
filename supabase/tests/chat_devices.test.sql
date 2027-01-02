\set ON_ERROR_STOP on
DO $acl$
BEGIN
  IF NOT has_table_privilege('authenticated','public.chat_devices','SELECT')
     OR NOT has_table_privilege('authenticated','public.chat_devices','INSERT')
     OR NOT has_table_privilege('authenticated','public.chat_devices','UPDATE')
     OR NOT has_table_privilege('authenticated','public.chat_devices','DELETE')
     OR has_table_privilege('anon','public.chat_devices','SELECT')
     OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='public.chat_devices'::regclass) THEN
    RAISE EXCEPTION 'Chat device registry ACL/RLS is not correctly configured';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='public' AND tablename='chat_devices'
      AND policyname='Chat device public keys visible to conversation participants'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='public' AND tablename='chat_devices'
      AND policyname='Users register their own chat devices'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname='public' AND tablename='chat_devices'
      AND policyname='Users update their own chat devices'
  ) THEN
    RAISE EXCEPTION 'Expected participant read and owner write policies';
  END IF;
END;
$acl$;

DO $constraints$
BEGIN
  BEGIN
    INSERT INTO public.chat_devices(id,user_id,public_key,key_fingerprint)
    VALUES (
      '20000000-0000-4000-8000-000000000011',
      '00000000-0000-4000-8000-000000000011',
      '{"kty":"EC","crv":"P-256","x":"abc","y":"def","d":"private"}',
      repeat('a',64)
    );
    RAISE EXCEPTION 'Private JWK material must be rejected';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;

  BEGIN
    INSERT INTO public.chat_devices(id,user_id,public_key,key_fingerprint)
    VALUES (
      '20000000-0000-4000-8000-000000000012',
      '00000000-0000-4000-8000-000000000011',
      '{"kty":"RSA","n":"abc","e":"AQAB"}',
      repeat('b',64)
    );
    RAISE EXCEPTION 'Non-P-256 keys must be rejected';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;
END;
$constraints$;
