-- Apply RPC ACLs only to routines already created at this point in the
-- chronological migration history. Several legacy/future names in this list
-- were never part of the clean schema at this version; later migrations own
-- the grants for routines introduced after this migration.
DO $$
BEGIN
  IF to_regprocedure('public.advance_freight_load(uuid)') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.advance_freight_load(uuid) FROM PUBLIC, anon, authenticated';
  END IF;

  IF to_regprocedure('public.create_freight_settlement_if_ready(uuid)') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.create_freight_settlement_if_ready(uuid) FROM PUBLIC, anon, authenticated';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.create_freight_settlement_if_ready(uuid) TO service_role';
  END IF;

  IF to_regprocedure('public.admin_set_product_status(uuid, text)') IS NOT NULL THEN
    EXECUTE 'REVOKE EXECUTE ON FUNCTION public.admin_set_product_status(uuid, text) FROM PUBLIC, anon';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.admin_set_product_status(uuid, text) TO authenticated';
  END IF;

  IF to_regprocedure('public.accept_freight_load(uuid)') IS NOT NULL THEN
    EXECUTE 'REVOKE EXECUTE ON FUNCTION public.accept_freight_load(uuid) FROM PUBLIC, anon';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.accept_freight_load(uuid) TO authenticated';
  END IF;

  IF to_regprocedure('public.confirm_freight_handover(uuid)') IS NOT NULL THEN
    EXECUTE 'REVOKE EXECUTE ON FUNCTION public.confirm_freight_handover(uuid) FROM PUBLIC, anon';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.confirm_freight_handover(uuid) TO authenticated';
  END IF;

  IF to_regprocedure('public.confirm_freight_receipt(uuid)') IS NOT NULL THEN
    EXECUTE 'REVOKE EXECUTE ON FUNCTION public.confirm_freight_receipt(uuid) FROM PUBLIC, anon';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.confirm_freight_receipt(uuid) TO authenticated';
  END IF;

  IF to_regprocedure('public.update_freight_tracking_location(uuid, double precision, double precision)') IS NOT NULL THEN
    EXECUTE 'REVOKE EXECUTE ON FUNCTION public.update_freight_tracking_location(uuid, double precision, double precision) FROM PUBLIC, anon';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.update_freight_tracking_location(uuid, double precision, double precision) TO authenticated';
  END IF;
END;
$$;
