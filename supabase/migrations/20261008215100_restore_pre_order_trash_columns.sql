-- Restore the soft-delete metadata expected by the pre-order trash lifecycle.
-- The clean-install baseline intentionally creates only the original columns;
-- later trash RPCs and reservation maintenance require these fields.
ALTER TABLE public.pre_orders
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_until timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid,
  ADD COLUMN IF NOT EXISTS deletion_reason text;

CREATE INDEX IF NOT EXISTS idx_pre_orders_trash_retention
  ON public.pre_orders (deleted_until)
  WHERE deleted_at IS NOT NULL;
