-- Align public.users.user_type with the enum introduced immediately
-- before this migration. The initial users table used TEXT plus a narrow
-- CHECK constraint, while later signup RPCs and the public profile table use
-- public.user_type_enum. The production catalog confirms the enum column type.
-- This conversion is conditional so it is safe against an already-converted
-- database as well as a clean replay.

DO $function$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'users'
      AND column_name = 'user_type'
      AND udt_name <> 'user_type_enum'
  ) THEN
    EXECUTE 'ALTER TABLE public.users DROP CONSTRAINT IF EXISTS users_user_type_check';
    EXECUTE $sql$
      ALTER TABLE public.users
      ALTER COLUMN user_type TYPE public.user_type_enum
      USING NULLIF(btrim(user_type), '')::public.user_type_enum
    $sql$;
  END IF;
END;
$function$;
