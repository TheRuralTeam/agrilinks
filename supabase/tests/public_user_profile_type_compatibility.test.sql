-- Regression test for the public profile migration's text/enum compatibility.
-- The source users.user_type has existed as TEXT in historical replay schemas and
-- as user_type_enum in the production schema. Both must convert without data loss.
DO $$
DECLARE
  v_label text;
  v_function_definition text;
  v_invalid_values text[];
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'public_user_profiles'
      AND column_name = 'user_type'
      AND udt_name = 'user_type_enum'
  ) THEN
    RAISE EXCEPTION 'public_user_profiles.user_type must use public.user_type_enum';
  END IF;

  FOREACH v_label IN ARRAY ARRAY['agente', 'agricultor', 'comprador', 'motorista'] LOOP
    IF v_label::text::public.user_type_enum IS DISTINCT FROM v_label::public.user_type_enum THEN
      RAISE EXCEPTION 'Text-to-enum conversion failed for role %', v_label;
    END IF;
  END LOOP;

  IF NULL::text::public.user_type_enum IS NOT NULL THEN
    RAISE EXCEPTION 'NULL user_type must remain NULL during conversion';
  END IF;

  SELECT array_agg(DISTINCT u.user_type::text ORDER BY u.user_type::text)
  INTO v_invalid_values
  FROM public.users AS u
  WHERE u.user_type IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_enum AS e
      JOIN pg_catalog.pg_type AS t ON t.oid = e.enumtypid
      JOIN pg_catalog.pg_namespace AS n ON n.oid = t.typnamespace
      WHERE n.nspname = 'public'
        AND t.typname = 'user_type_enum'
        AND e.enumlabel = u.user_type::text
    );

  IF cardinality(v_invalid_values) > 0 THEN
    RAISE EXCEPTION 'Unexpected user_type values remain: %', array_to_string(v_invalid_values, ', ');
  END IF;

  SELECT pg_catalog.pg_get_functiondef('public.sync_public_user_profile()'::regprocedure)
  INTO v_function_definition;

  IF position('NEW.user_type::text' IN v_function_definition) = 0
     OR position('public.user_type_enum' IN v_function_definition) = 0 THEN
    RAISE EXCEPTION 'sync_public_user_profile() must explicitly cast source user_type through text to public.user_type_enum';
  END IF;

  RAISE NOTICE 'PASS: public profile role conversion supports historical TEXT and production enum schemas';
END;
$$;
