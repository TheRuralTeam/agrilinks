-- Delete-for-everyone for direct E2EE chat.
-- The database only tombstones ciphertext/metadata and queues opaque Storage paths.
-- Object bytes are removed exclusively through the Supabase Storage API by a service-role Edge Function.
begin;

alter table public.messages
  add column if not exists deleted_for_everyone_at timestamptz,
  add column if not exists deleted_by uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'messages_delete_for_everyone_pair_check'
      and conrelid = 'public.messages'::regclass
  ) then
    alter table public.messages
      add constraint messages_delete_for_everyone_pair_check
      check (
        (deleted_for_everyone_at is null and deleted_by is null)
        or
        (deleted_for_everyone_at is not null and deleted_by is not null)
      );
  end if;
end;
$$;

create table if not exists public.chat_attachment_deletion_queue (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null unique references public.messages(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  requested_by uuid not null,
  bucket_id text not null default 'chat-files' check (bucket_id = 'chat-files'),
  object_paths text[] not null default '{}',
  status text not null default 'pending'
    check (status in ('pending','processing','completed','failed')),
  attempts integer not null default 0 check (attempts >= 0),
  last_error text,
  locked_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_chat_attachment_deletion_queue_retry
  on public.chat_attachment_deletion_queue(status, updated_at)
  where status in ('pending','failed','processing');

alter table public.chat_attachment_deletion_queue enable row level security;
revoke all on public.chat_attachment_deletion_queue from public, anon, authenticated;
grant all on public.chat_attachment_deletion_queue to service_role;

create policy "Participants can read tombstoned attachment cleanup jobs"
  on public.chat_attachment_deletion_queue
  for select to authenticated
  using (
    exists (
      select 1 from public.messages m
      where m.id = chat_attachment_deletion_queue.message_id
        and m.deleted_for_everyone_at is not null
        and auth.uid() in (m.sender_id, m.receiver_id)
    )
  );
grant select on public.chat_attachment_deletion_queue to authenticated;

create or replace function public.enforce_chat_message_tombstone()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.deleted_for_everyone_at is null and new.deleted_for_everyone_at is not null then
    if new.deleted_by is distinct from auth.uid()
      or new.sender_id is distinct from auth.uid()
      or new.content is distinct from 'agrilink-e2ee:deleted:v1'
      or new.files is not null
      or not exists (
        select 1
        from public.chat_attachment_deletion_queue q
        where q.message_id = old.id
          and q.requested_by = auth.uid()
          and q.status = 'pending'
      ) then
      raise exception 'Message tombstones must be created through the authorized delete RPC'
        using errcode = '23514';
    end if;
  elsif old.deleted_for_everyone_at is not null then
    if new.deleted_for_everyone_at is distinct from old.deleted_for_everyone_at
      or new.deleted_by is distinct from old.deleted_by
      or new.content is distinct from 'agrilink-e2ee:deleted:v1'
      or new.files is not null then
      raise exception 'A deleted message cannot be restored or modified'
        using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_chat_message_tombstone() from public, anon, authenticated;
drop trigger if exists enforce_chat_message_tombstone on public.messages;
create trigger enforce_chat_message_tombstone
before update on public.messages
for each row execute function public.enforce_chat_message_tombstone();

create or replace function public.delete_chat_message_for_everyone(p_message_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_message public.messages%rowtype;
  v_paths text[] := '{}';
  v_queue_id uuid;
  v_file jsonb;
  v_path text;
begin
  if v_actor is null or p_message_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select * into v_message
  from public.messages
  where id = p_message_id
  for update;

  if not found or v_message.sender_id is distinct from v_actor then
    raise exception 'Only the original sender can delete this message for everyone'
      using errcode = '42501';
  end if;

  if v_message.deleted_for_everyone_at is not null then
    select id into v_queue_id
    from public.chat_attachment_deletion_queue
    where message_id = p_message_id;
    return v_queue_id;
  end if;

  if v_message.conversation_id is null then
    raise exception 'Message has no valid conversation' using errcode = '23514';
  end if;

  if v_message.files is not null then
    if jsonb_typeof(v_message.files) <> 'array' then
      raise exception 'Attachment metadata is invalid; deletion was not applied'
        using errcode = '23514';
    end if;

    for v_file in select value from jsonb_array_elements(v_message.files)
    loop
      v_path := v_file ->> 'path';
      if v_path is null
        or (v_file ->> 'encrypted') is distinct from 'true'
        or (v_file ->> 'sender_id') is distinct from v_actor::text
        or v_path !~ ('^' || v_actor::text || '/' || v_message.conversation_id::text || '/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89aAbB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$') then
        raise exception 'Attachment path is not a valid encrypted chat object; deletion was not applied'
          using errcode = '23514';
      end if;
      v_paths := array_append(v_paths, v_path);
    end loop;
  end if;

  insert into public.chat_attachment_deletion_queue(
    message_id, conversation_id, requested_by, bucket_id, object_paths
  ) values (
    p_message_id, v_message.conversation_id, v_actor, 'chat-files', v_paths
  )
  returning id into v_queue_id;

  -- Tombstone is visible to both participants immediately. The E2EE plaintext is
  -- never available to this function; only the ciphertext envelope is replaced.
  update public.messages
  set content = 'agrilink-e2ee:deleted:v1',
      files = null,
      deleted_for_everyone_at = clock_timestamp(),
      deleted_by = v_actor
  where id = p_message_id;

  return v_queue_id;
end;
$$;

revoke all on function public.delete_chat_message_for_everyone(uuid) from public, anon;
grant execute on function public.delete_chat_message_for_everyone(uuid) to authenticated;

create or replace function public.claim_chat_attachment_deletions_for_participant()
returns table(queue_id uuid, bucket_id text, object_paths text[])
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  return query
  with candidates as (
    select q.id
    from public.chat_attachment_deletion_queue q
    where exists (
        select 1 from public.messages m
        where m.id = q.message_id
          and m.deleted_for_everyone_at is not null
          and v_actor in (m.sender_id, m.receiver_id)
      )
      and (
        q.status in ('pending','failed')
        or (q.status = 'processing' and (q.locked_at is null or q.locked_at < clock_timestamp() - interval '5 minutes'))
      )
    order by q.created_at
    limit 20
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

create or replace function public.complete_chat_attachment_deletion_for_participant(p_queue_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.chat_attachment_deletion_queue
  set status = 'completed',
      completed_at = clock_timestamp(),
      locked_at = null,
      last_error = null,
      updated_at = clock_timestamp()
  where id = p_queue_id
    and status = 'processing'
    and exists (
      select 1 from public.messages m
      where m.id = public.chat_attachment_deletion_queue.message_id
        and m.deleted_for_everyone_at is not null
        and auth.uid() in (m.sender_id, m.receiver_id)
    );
  return found;
end;
$$;

create or replace function public.fail_chat_attachment_deletion_for_participant(p_queue_id uuid, p_error text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.chat_attachment_deletion_queue
  set status = 'failed',
      locked_at = null,
      last_error = left(coalesce(p_error, 'Storage deletion failed'), 500),
      updated_at = clock_timestamp()
  where id = p_queue_id
    and status = 'processing'
    and exists (
      select 1 from public.messages m
      where m.id = public.chat_attachment_deletion_queue.message_id
        and m.deleted_for_everyone_at is not null
        and auth.uid() in (m.sender_id, m.receiver_id)
    );
  return found;
end;
$$;

revoke all on function public.claim_chat_attachment_deletions_for_participant() from public, anon;
revoke all on function public.complete_chat_attachment_deletion_for_participant(uuid) from public, anon;
revoke all on function public.fail_chat_attachment_deletion_for_participant(uuid, text) from public, anon;
grant execute on function public.claim_chat_attachment_deletions_for_participant() to authenticated;
grant execute on function public.complete_chat_attachment_deletion_for_participant(uuid) to authenticated;
grant execute on function public.fail_chat_attachment_deletion_for_participant(uuid, text) to authenticated;

-- Either participant may remove a queued object after the sender has tombstoned
-- the message. This lets the recipient finish cleanup if the sender goes offline.
drop policy if exists "Participants can delete tombstoned chat attachments" on storage.objects;
create policy "Participants can delete tombstoned chat attachments"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'chat-files'
  and exists (
    select 1
    from public.chat_attachment_deletion_queue q
    join public.messages m on m.id = q.message_id
    where q.bucket_id = storage.objects.bucket_id
      and storage.objects.name = any(q.object_paths)
      and m.deleted_for_everyone_at is not null
      and auth.uid() in (m.sender_id, m.receiver_id)
  )
);

-- An attachment remains downloadable only while a live message still references it.
-- This immediately blocks reads after the DB tombstone, even if physical deletion is pending.
drop policy if exists "Conversation participants can read private chat files" on storage.objects;
create policy "Conversation participants can read referenced private chat files"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'chat-files'
  and exists (
    select 1
    from public.conversations c
    join public.messages m on m.conversation_id = c.id
    where c.id::text = (storage.foldername(name))[2]
      and auth.uid() in (c.user_id, c.participant_id, c.peer_user_id)
      and m.deleted_for_everyone_at is null
      and m.files @> jsonb_build_array(jsonb_build_object('path', storage.objects.name))
  )
);

-- Preserve access to the legacy chatfiles bucket; it is not part of the new
-- delete-for-everyone queue and may contain historical flat/legacy paths.
create policy "Conversation participants can read legacy private chatfiles"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'chatfiles'
  and exists (
    select 1
    from public.conversations c
    where c.id::text = (storage.foldername(name))[2]
      and auth.uid() in (c.user_id, c.participant_id, c.peer_user_id)
  )
);

-- Legacy flat objects remain uploader-only, unchanged.
commit;
