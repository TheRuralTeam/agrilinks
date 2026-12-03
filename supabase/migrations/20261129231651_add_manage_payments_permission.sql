-- Adds a dedicated permission for financial operations.
-- Kept in a separate migration so later migrations can safely use this enum value.
ALTER TYPE public.admin_permission
ADD VALUE IF NOT EXISTS 'manage_payments';
