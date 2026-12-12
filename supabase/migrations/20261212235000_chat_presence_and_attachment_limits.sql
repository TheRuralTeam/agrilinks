-- Durable last-seen timestamps for direct chat presence.
-- Realtime Presence is the source of truth for Online; this table stores last activity.
begin;

-- A user may subscribe to their own private presence topic. Other users may subscribe
-- only when they share a direct conversation with that user.
drop policy if exists "Participantes autorizados podem subscrever presença do chat"
  on realtime.messages;

create policy "Participantes autorizados podem subscrever presença do chat"
  on realtime.messages
  for select
  to authenticated
  using (
    case
      when realtime.topic() ~ '^chat-presence:[0-9a-fA-F-]{36}$' then
        exists (
          select 1
          from public.conversations c
          where c.id = substring(realtime.topic() from 15)::uuid
            and auth.uid() in (c.user_id, c.participant_id, c.peer_user_id)
        )
      when realtime.topic() ~ '^user-presence:[0-9a-fA-F-]{36}$' then
        auth.uid() = substring(realtime.topic() from 15)::uuid
        or exists (
          select 1
          from public.conversations c
          where auth.uid() in (c.user_id, c.participant_id, c.peer_user_id)
            and substring(realtime.topic() from 15)::uuid
              in (c.user_id, c.participant_id, c.peer_user_id)
        )
        or exists (
          select 1
          from public.messages m
          where (m.sender_id = auth.uid() and m.receiver_id = substring(realtime.topic() from 15)::uuid)
             or (m.receiver_id = auth.uid() and m.sender_id = substring(realtime.topic() from 15)::uuid)
        )
      else false
    end
  );

create table if not exists public.chat_presence (
  user_id uuid primary key references auth.users(id) on delete cascade,
  last_seen_at timestamptz not null default now()
);

alter table public.chat_presence enable row level security;
revoke all on public.chat_presence from public, anon, authenticated;

create or replace function public.touch_chat_presence()
returns timestamptz
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_last_seen timestamptz;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  insert into public.chat_presence (user_id, last_seen_at)
  values (v_user_id, clock_timestamp())
  on conflict (user_id)
  do update set last_seen_at = excluded.last_seen_at
  returning last_seen_at into v_last_seen;

  return v_last_seen;
end;
$$;

create or replace function public.get_chat_last_seen(p_user_id uuid)
returns timestamptz
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_last_seen timestamptz;
begin
  if v_actor is null or p_user_id is null or p_user_id = v_actor then
    raise exception 'Invalid chat participant' using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.conversations c
    where (
      v_actor in (c.user_id, c.participant_id, c.peer_user_id)
      and p_user_id in (c.user_id, c.participant_id, c.peer_user_id)
    )
    or exists (
      select 1
      from public.messages m
      where m.conversation_id = c.id
        and ((m.sender_id = v_actor and m.receiver_id = p_user_id)
          or (m.sender_id = p_user_id and m.receiver_id = v_actor))
    )
  ) then
    raise exception 'Not a participant in a shared conversation' using errcode = '42501';
  end if;

  select cp.last_seen_at into v_last_seen
  from public.chat_presence cp
  where cp.user_id = p_user_id;

  return v_last_seen;
end;
$$;

revoke all on function public.touch_chat_presence() from public, anon;
revoke all on function public.get_chat_last_seen(uuid) from public, anon;
grant execute on function public.touch_chat_presence() to authenticated;
grant execute on function public.get_chat_last_seen(uuid) to authenticated;

-- AES-GCM adds a 16-byte authentication tag to the 2 MiB plaintext file.
update storage.buckets
set public = false,
    file_size_limit = 2097168
where id in ('chat-files', 'chatfiles');

do $$
begin
  if has_function_privilege('anon', 'public.touch_chat_presence()', 'EXECUTE')
    or has_function_privilege('anon', 'public.get_chat_last_seen(uuid)', 'EXECUTE') then
    raise exception 'Anonymous chat presence access must remain revoked';
  end if;
  if not has_function_privilege('authenticated', 'public.touch_chat_presence()', 'EXECUTE')
    or not has_function_privilege('authenticated', 'public.get_chat_last_seen(uuid)', 'EXECUTE') then
    raise exception 'Authenticated chat presence RPC grants are missing';
  end if;
end;
$$;

commit;
