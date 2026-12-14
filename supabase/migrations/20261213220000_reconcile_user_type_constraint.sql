-- Reconcile the legacy users.user_type check with the supported marketplace roles.
-- The original table baseline allowed only farmer/agent even though later signup
-- flows and the user_type_enum support buyer and driver accounts.
-- NOT VALID preserves any historical rows while enforcing the complete role set
-- for all new inserts and updates; existing rows can be audited separately.

BEGIN;

ALTER TABLE public.users
  DROP CONSTRAINT IF EXISTS users_user_type_check;

ALTER TABLE public.users
  ADD CONSTRAINT users_user_type_check
  CHECK (user_type IN ('agricultor', 'comprador', 'agente', 'motorista'))
  NOT VALID;

COMMIT;
