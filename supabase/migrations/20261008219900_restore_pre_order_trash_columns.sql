-- Restore the soft-delete columns required by the pre-order trash lifecycle.
-- These fields are referenced by the trash, restore and expiration workflows,
-- but their schema baseline was missing from the executable migration history.
ALTER TABLE public.pre_orders
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_until timestamptz;

CREATE INDEX IF NOT EXISTS idx_pre_orders_deleted_until
  ON public.pre_orders (deleted_until)
  WHERE deleted_at IS NOT NULL;
