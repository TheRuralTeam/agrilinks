-- The production users.user_type column is user_type_enum, while the
-- historical baseline creates it as text with a CHECK constraint.
-- That text-bound CHECK expression cannot be revalidated against an enum
-- during ALTER COLUMN TYPE (operator enum = text). Drop the legacy check
-- before conversion; the enum itself enforces the allowed values.
-- On production this is a no-op because the column is already the enum.
DO $$
DECLARE
  v_data_type text;
BEGIN
  SELECT c.data_type
    INTO v_data_type
  FROM information_schema.columns AS c
  WHERE c.table_schema = 'public'
    AND c.table_name = 'users'
    AND c.column_name = 'user_type';

  IF v_data_type IN ('text', 'character varying') THEN
    ALTER TABLE public.users
      DROP CONSTRAINT IF EXISTS users_user_type_check;

    ALTER TABLE public.users
      ALTER COLUMN user_type TYPE public.user_type_enum
      USING NULLIF(user_type::text, '')::public.user_type_enum;
  END IF;
END;
$$;
