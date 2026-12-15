\set ON_ERROR_STOP on
do $acl$
begin
 if has_function_privilege('anon','public.get_chat_cleanup_cron_secret_service()','EXECUTE')
   or has_function_privilege('authenticated','public.get_chat_cleanup_cron_secret_service()','EXECUTE')
   or not has_function_privilege('service_role','public.get_chat_cleanup_cron_secret_service()','EXECUTE') then
   raise exception 'Chat cleanup secret RPC ACL is not service-role-only';
 end if;
end
$acl$;

select set_config('request.jwt.claim.role','service_role',false);
set role service_role;
do $secret$
begin
 if public.get_chat_cleanup_cron_secret_service() <> 'ci-secret-not-production' then
  raise exception 'Service role could not retrieve the configured Vault secret';
 end if;
end
$secret$;
reset role;
