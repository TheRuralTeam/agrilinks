-- The production users.user_type column is user_type_enum, while the
-- historical table baseline creates it as text. Normalize the clean replay
-- before later functions declare user_type_enum return columns.
-- On production this is a no-op because the column is already the enum.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'users'
      AND column_name = 'user_type'
      AND data_type IN ('text', 'character varying')
  ) THEN
    ALTER TABLE public.users
      ALTER COLUMN user_type TYPE public.user_type_enum
      USING NULLIF(user_type::text, '')::public.user_type_enum;
  END IF;
END;
$$;
