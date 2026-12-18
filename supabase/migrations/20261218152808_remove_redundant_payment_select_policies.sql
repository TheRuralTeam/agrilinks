-- Remove only redundant authenticated SELECT policies whose access is already covered.
-- payment_allocations_select_own is included by Payment participants can read allocations.
-- payment_intents_select_own duplicates Users can view their payment intents.
BEGIN;
DROP POLICY IF EXISTS payment_allocations_select_own ON public.payment_allocations;
DROP POLICY IF EXISTS payment_intents_select_own ON public.payment_intents;
COMMIT;
