-- Separate logistics receipt from commercial completion and financial release.
-- Buyer receipt remains a logistics event. It must not mutate pre_orders.status
-- or make financial allocations available as an implicit trigger side effect.
DROP TRIGGER IF EXISTS trg_complete_pre_order_after_buyer_receipt
  ON public.freight_loads;
DROP TRIGGER IF EXISTS trg_release_marketplace_allocations_after_buyer_receipt
  ON public.freight_loads;
DROP TRIGGER IF EXISTS sync_pre_order_after_freight_load_status
  ON public.freight_loads;

-- The accepted-order logistics creation trigger was installed twice. Keep the
-- guarded trigger and remove the legacy duplicate; the function is idempotent.
DROP TRIGGER IF EXISTS create_freight_load_after_pre_order_acceptance
  ON public.pre_orders;

DROP FUNCTION IF EXISTS public.complete_pre_order_after_buyer_receipt();
DROP FUNCTION IF EXISTS public.release_marketplace_allocations_after_buyer_receipt();
DROP FUNCTION IF EXISTS public.sync_pre_order_with_freight_load();

COMMENT ON FUNCTION public.confirm_freight_receipt(uuid) IS
  'Records the buyer receipt in the logistics lifecycle only; it does not complete the commercial pre-order or release financial allocations.';
