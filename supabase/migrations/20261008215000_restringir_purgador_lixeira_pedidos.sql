-- A limpeza definitiva da lixeira é uma rotina de manutenção.
-- Algumas instalações ainda não possuem o purgador (a função não é criada
-- pelas migrações anteriores). Não bloquear a reconstrução nessas instalações.
-- Se a rotina existir, limitar a execução exclusivamente ao service_role.
DO $migration$
BEGIN
  IF to_regprocedure('public.purge_expired_pre_order_trash()') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.purge_expired_pre_order_trash() FROM PUBLIC, anon, authenticated';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.purge_expired_pre_order_trash() TO service_role';
  END IF;
END;
$migration$;
