-- A limpeza definitiva da lixeira é uma rotina de manutenção.
-- A função pode não existir na cadeia reconstruída até a migração que cria
-- os campos de lixeira. Restringir quando estiver presente.
DO $function$
BEGIN
  IF to_regprocedure('public.purge_expired_pre_order_trash()') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.purge_expired_pre_order_trash() FROM PUBLIC, anon, authenticated';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.purge_expired_pre_order_trash() TO service_role';
  END IF;
END;
$function$;
