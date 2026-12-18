-- Validate two previously NOT VALID constraints after confirming no production rows violate them.
-- No row data is changed; PostgreSQL validates existing data and enforces both checks going forward.
BEGIN;
ALTER TABLE public.payment_authorized_recipients
  VALIDATE CONSTRAINT payment_authorized_recipients_bank_name_length;
ALTER TABLE public.users
  VALIDATE CONSTRAINT users_user_type_check;
COMMIT;
