-- Align public.users.user_type with the enum introduced immediately
-- before this migration. The initial users table used TEXT plus a narrow
-- CHECK constraint, while later signup RPCs and the public profile table use
-- public.user_type_enum. The production catalog confirms the enum column type.

ALTER TABLE public.users
  DROP CONSTRAINT IF EXISTS users_user_type_check;

ALTER TABLE public.users
  ALTER COLUMN user_type TYPE public.user_type_enum
  USING NULLIF(btrim(user_type), '')::public.user_type_enum;
