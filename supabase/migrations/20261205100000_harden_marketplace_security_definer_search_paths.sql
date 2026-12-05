-- Forward-only hardening for marketplace and messaging RPCs.
-- Historical migrations remain byte-for-byte aligned with the production ledger.
ALTER FUNCTION public.set_updated_at()
  SET search_path = '';

ALTER FUNCTION public.payment_status_transition_allowed(text, text)
  SET search_path = '';

ALTER FUNCTION public.send_message(uuid, uuid, text, jsonb)
  SET search_path = '';

ALTER FUNCTION public.send_message(uuid, uuid, uuid, text)
  SET search_path = '';

ALTER FUNCTION public.create_marketplace_pre_order(uuid, numeric, text, double precision, double precision, uuid)
  SET search_path = '';

ALTER FUNCTION public.release_marketplace_reservation(uuid, boolean)
  SET search_path = '';

ALTER FUNCTION public.consume_marketplace_reservation()
  SET search_path = '';

ALTER FUNCTION public.expire_marketplace_reservations()
  SET search_path = '';
