-- Independent, service-role-only worker for durable chat attachment deletion.
-- The Vault secret is provisioned separately; until then the scheduled request is a no-op.
begin;

create or replace function public.claim_chat_attachment_deletions_service()
returns table(queue_id uuid, bucket_id text, object_paths text[])
language plpgsql
security definer
set search_path = ''
as $$
begin
  if current_setting('request.jwt.claim.role', true) is distinct from 'service_role' then
    raise exception 'Service role required' using errcode = '42501';
  end if;

  return query
  with candidates as (
    select q.id
    from public.chat_attachment_deletion_queue q
    where q.attempts < 12
      and (
        q.status in ('pending','failed')
        or (q.status = 'processing' and (q.locked_at is null or q.locked_at < clock_timestamp() - interval '5 minutes'))
      )
    order by q.created_at
    limit 50
    for update skip locked
  )
  update public.chat_attachment_deletion_queue q
  set status = 'processing',
      attempts = q.attempts + 1,
      locked_at = clock_timestamp(),
      updated_at = clock_timestamp(),
      last_error = null
  from candidates c
  where q.id = c.id
  returning q.id, q.bucket_id, q.object_paths;
end;
$$;

create or replace function public.complete_chat_attachment_deletion_service(p_queue_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if current_setting('request.jwt.claim.role', true) is distinct from 'service_role' then
    raise exception 'Service role required' using errcode = '42501';
  end if;

  update public.chat_attachment_deletion_queue
  set status = 'completed',
      completed_at = clock_timestamp(),
      locked_at = null,
      last_error = null,
      updated_at = clock_timestamp()
  where id = p_queue_id and status = 'processing';
  return found;
end;
$$;

create or replace function public.fail_chat_attachment_deletion_service(p_queue_id uuid, p_error text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if current_setting('request.jwt.claim.role', true) is distinct from 'service_role' then
    raise exception 'Service role required' using errcode = '42501';
  end if;

  update public.chat_attachment_deletion_queue
  set status = case when attempts >= 12 then 'failed' else 'pending' end,
      locked_at = null,
      last_error = left(coalesce(p_error, 'Storage cleanup failed'), 500),
      updated_at = clock_timestamp()
  where id = p_queue_id and status = 'processing';
  return found;
end;
$$;

revoke all on function public.claim_chat_attachment_deletions_service() from public, anon, authenticated;
revoke all on function public.complete_chat_attachment_deletion_service(uuid) from public, anon, authenticated;
revoke all on function public.fail_chat_attachment_deletion_service(uuid, text) from public, anon, authenticated;
grant execute on function public.claim_chat_attachment_deletions_service() to service_role;
grant execute on function public.complete_chat_attachment_deletion_service(uuid) to service_role;
grant execute on function public.fail_chat_attachment_deletion_service(uuid, text) to service_role;

-- Supabase-managed pg_cron + pg_net + Vault are already installed in this project.
-- No request is sent unless the operator has provisioned chat_cleanup_cron_secret in Vault.
do $$
declare
  v_job_id bigint;
begin
  -- Keep local/CI migration replay portable when optional Supabase extensions
  -- are not installed. Production already has all three extensions enabled.
  if to_regclass('cron.job') is not null
    and to_regclass('vault.decrypted_secrets') is not null
    and to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is not null then
    for v_job_id in select jobid from cron.job where jobname = 'agrilink-chat-attachment-cleanup'
    loop
      perform cron.unschedule(v_job_id);
    end loop;

    perform cron.schedule(
      'agrilink-chat-attachment-cleanup',
      '* * * * *',
      $job$
        select net.http_post(
          url := 'https://oqcrfqtlfqwrxxmsjpaf.supabase.co/functions/v1/process-chat-attachment-deletions-cron',
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'x-chat-cleanup-secret',
            coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'chat_cleanup_cron_secret' limit 1), '')
          ),
          body := '{}'::jsonb,
          timeout_milliseconds := 10000
        )
        where exists (
          select 1 from vault.decrypted_secrets
          where name = 'chat_cleanup_cron_secret' and decrypted_secret <> ''
        );
      $job$
    );
  end if;
end;
$$;

commit;
