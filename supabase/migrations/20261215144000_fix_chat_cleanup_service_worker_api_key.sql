-- Supabase sb_secret API keys are authorized by the service_role ACL,
-- but do not populate request.jwt.claim.role. Restrict execution by ACL only.
create or replace function public.claim_chat_attachment_deletions_service()
returns table(queue_id uuid, bucket_id text, object_paths text[])
language plpgsql
security definer
set search_path = ''
as $fn$
begin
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
$fn$;

create or replace function public.complete_chat_attachment_deletion_service(p_queue_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  update public.chat_attachment_deletion_queue
  set status = 'completed',
      completed_at = clock_timestamp(),
      locked_at = null,
      last_error = null,
      updated_at = clock_timestamp()
  where id = p_queue_id and status = 'processing';
  return found;
end;
$fn$;

create or replace function public.fail_chat_attachment_deletion_service(p_queue_id uuid, p_error text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  update public.chat_attachment_deletion_queue
  set status = case when attempts >= 12 then 'failed' else 'pending' end,
      locked_at = null,
      last_error = left(coalesce(p_error, 'Storage cleanup failed'), 500),
      updated_at = clock_timestamp()
  where id = p_queue_id and status = 'processing';
  return found;
end;
$fn$;

revoke all on function public.claim_chat_attachment_deletions_service() from public, anon, authenticated;
revoke all on function public.complete_chat_attachment_deletion_service(uuid) from public, anon, authenticated;
revoke all on function public.fail_chat_attachment_deletion_service(uuid, text) from public, anon, authenticated;
grant execute on function public.claim_chat_attachment_deletions_service() to service_role;
grant execute on function public.complete_chat_attachment_deletion_service(uuid) to service_role;
grant execute on function public.fail_chat_attachment_deletion_service(uuid, text) to service_role;
