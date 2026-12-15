-- Expose the scheduled cleanup secret only to the service role.
-- The Edge Function retrieves it with its server-side service key, so the same
-- secret does not need to be duplicated in Edge Function environment settings.
begin;

create or replace function public.get_chat_cleanup_cron_secret_service()
returns text
language plpgsql
security definer
set search_path = ''
as $secret$
declare
  v_secret text;
begin
  if current_setting('request.jwt.claim.role', true) is distinct from 'service_role' then
    raise exception 'Service role required' using errcode = '42501';
  end if;

  if to_regclass('vault.decrypted_secrets') is null then
    return null;
  end if;

  select decrypted_secret into v_secret
  from vault.decrypted_secrets
  where name = 'chat_cleanup_cron_secret'
  limit 1;

  return v_secret;
end;
$secret$;

revoke all on function public.get_chat_cleanup_cron_secret_service() from public, anon, authenticated;
grant execute on function public.get_chat_cleanup_cron_secret_service() to service_role;

commit;
