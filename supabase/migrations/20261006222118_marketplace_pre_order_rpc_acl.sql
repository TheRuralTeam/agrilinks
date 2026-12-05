-- This ACL migration is timestamped before the RPC is introduced
-- by 20261007010000_fix_marketplace_pre_order_schema.sql.
-- Keep the ordering safe on a clean rebuild; the later function migration
-- applies the definitive grants immediately after creating the RPC.
DO $migration$
BEGIN
  IF to_regprocedure(
    'public.create_marketplace_pre_order(uuid,numeric,text,double precision,double precision,uuid)'
  ) IS NOT NULL THEN
    EXECUTE 'REVOKE EXECUTE ON FUNCTION public.create_marketplace_pre_order(uuid,numeric,text,double precision,double precision,uuid) FROM anon';
    EXECUTE 'REVOKE EXECUTE ON FUNCTION public.create_marketplace_pre_order(uuid,numeric,text,double precision,double precision,uuid) FROM PUBLIC';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.create_marketplace_pre_order(uuid,numeric,text,double precision,double precision,uuid) TO authenticated';
  END IF;
END
$migration$;
