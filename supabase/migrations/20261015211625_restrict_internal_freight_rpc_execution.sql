BEGIN;
-- advance_freight_load(uuid) was retired; the supported client RPC is
-- advance_freight_load_status(uuid, text), whose authenticated ACL is managed
-- by its owning migration. Do not revoke that user-facing workflow here.
--
-- Later RPCs are intentionally secured by the migrations that create them:
-- create_freight_settlement_if_ready(uuid) (20261123160000),
-- confirm_freight_receipt(uuid) (20261123120000), and
-- confirm_freight_handover(uuid) (20261204110000).
-- update_freight_tracking_location(...) is a retired/non-existent legacy RPC.
-- Keeping their ACL statements here breaks a chronological clean replay.
REVOKE EXECUTE ON FUNCTION public.admin_set_product_status(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_product_status(uuid, text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.accept_freight_load(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.accept_freight_load(uuid) TO authenticated;
COMMIT;
