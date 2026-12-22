-- The RPC is SECURITY DEFINER and performs its own driver, vehicle,
-- availability, capacity and schedule validation. Only signed-in users
-- should be able to invoke it; the function itself rejects non-drivers.
GRANT EXECUTE ON FUNCTION public.accept_freight_load(uuid, uuid, boolean) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.accept_freight_load(uuid, uuid, boolean) FROM anon;
