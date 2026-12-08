-- A limpeza definitiva da lixeira é uma rotina de manutenção.
-- Não deve ficar exposta ao cliente nem ao papel authenticated.
-- A função não faz parte do esquema reconstruído em todas as instalações;
-- aplicar a ACL apenas quando a rotina existir.
DO $$
BEGIN
  IF to_regprocedure('public.purge_expired_pre_order_trash()') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.purge_expired_pre_order_trash() FROM PUBLIC, anon, authenticated';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.purge_expired_pre_order_trash() TO service_role';
  END IF;
END;
$$;
