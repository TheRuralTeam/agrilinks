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

set role service_role;
do $worker$
declare
  v_job record;
  v_completed boolean;
  v_failed boolean;
  v_seen integer := 0;
begin
  for v_job in select * from public.claim_chat_attachment_deletions_service() loop
    v_seen := v_seen + 1;
    if v_job.queue_id = '00000000-0000-4000-8000-000000000091' then
      v_completed := public.complete_chat_attachment_deletion_service(v_job.queue_id);
      if v_completed is distinct from true then raise exception 'Service worker could not complete a claimed job'; end if;
    elsif v_job.queue_id = '00000000-0000-4000-8000-000000000092' then
      v_failed := public.fail_chat_attachment_deletion_service(v_job.queue_id,'Storage cleanup failed');
      if v_failed is distinct from true then raise exception 'Service worker could not return a failed job to retry'; end if;
    else
      raise exception 'Service worker claimed an unexpected queue item';
    end if;
  end loop;
  if v_seen <> 2 then raise exception 'Service worker did not claim the expected batch'; end if;
end;
$worker$;
reset role;

insert into public.chat_attachment_deletion_queue(id,bucket_id,object_paths)
values
 ('00000000-0000-4000-8000-000000000091','chat-files',array['00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000002/00000000-0000-4000-8000-000000000003']),
 ('00000000-0000-4000-8000-000000000092','chat-files',array['00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000002/00000000-0000-4000-8000-000000000004']);

set role service_role;
do $worker$
declare
  v_job record;
  v_completed boolean;
  v_failed boolean;
begin
  select * into v_job from public.claim_chat_attachment_deletions_service();
  if v_job.queue_id <> '00000000-0000-4000-8000-000000000091' then
    raise exception 'Service worker did not claim the oldest queued attachment';
  end if;
  v_completed := public.complete_chat_attachment_deletion_service(v_job.queue_id);
  if v_completed is distinct from true then raise exception 'Service worker could not complete a claimed job'; end if;

  select * into v_job from public.claim_chat_attachment_deletions_service();
  if v_job.queue_id <> '00000000-0000-4000-8000-000000000092' then
    raise exception 'Service worker did not claim the next queued attachment';
  end if;
  v_failed := public.fail_chat_attachment_deletion_service(v_job.queue_id,'Storage cleanup failed');
  if v_failed is distinct from true then raise exception 'Service worker could not return a failed job to retry'; end if;
end;
$worker$;
reset role;

do $queue_assert$
begin
 if (select status from public.chat_attachment_deletion_queue where id='00000000-0000-4000-8000-000000000091') <> 'completed'
   or (select status from public.chat_attachment_deletion_queue where id='00000000-0000-4000-8000-000000000092') <> 'pending' then
   raise exception 'Service worker queue state transitions are invalid';
 end if;
 if has_function_privilege('anon','public.claim_chat_attachment_deletions_service()','EXECUTE')
   or has_function_privilege('authenticated','public.claim_chat_attachment_deletions_service()','EXECUTE')
   or not has_function_privilege('service_role','public.claim_chat_attachment_deletions_service()','EXECUTE') then
   raise exception 'Service worker RPC ACLs are not service-role-only';
 end if;
end
$queue_assert$;
