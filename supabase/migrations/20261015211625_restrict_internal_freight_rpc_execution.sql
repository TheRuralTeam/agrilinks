BEGIN;
-- advance_freight_load(uuid) was retired; the supported client RPC is
-- advance_freight_load_status(uuid, text), whose authenticated ACL is managed
-- by its owning migration. Do not revoke that user-facing workflow here.
REVOKE ALL ON FUNCTION public.create_freight_settlement_if_ready(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_freight_settlement_if_ready(uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public.admin_set_product_status(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_product_status(uuid, text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.accept_freight_load(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_freight_load(uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.confirm_freight_handover(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_freight_handover(uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.confirm_freight_receipt(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_freight_receipt(uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.update_freight_tracking_location(uuid, double precision, double precision) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_freight_tracking_location(uuid, double precision, double precision) TO authenticated;
COMMIT;
