\set ON_ERROR_STOP on
-- Actor and peer can see each other's persisted activity through a shared chat.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', false);
set role authenticated;
select public.touch_chat_presence();
reset role;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', false);
set role authenticated;
select public.touch_chat_presence();
reset role;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', false);
set role authenticated;
do $$
declare
  last_seen timestamptz;
begin
  last_seen := public.get_chat_last_seen('00000000-0000-4000-8000-000000000002');
  if last_seen is null then
    raise exception 'shared chat last-seen timestamp was not returned';
  end if;
  if has_function_privilege('anon', 'public.touch_chat_presence()', 'EXECUTE')
    or has_function_privilege('anon', 'public.get_chat_last_seen(uuid)', 'EXECUTE') then
    raise exception 'anonymous users must not execute chat presence RPCs';
  end if;
  if has_function_privilege('authenticated', 'public.touch_chat_presence()', 'EXECUTE') = false
    or has_function_privilege('authenticated', 'public.get_chat_last_seen(uuid)', 'EXECUTE') = false then
    raise exception 'authenticated users are missing chat presence RPC grants';
  end if;
end;
$$;

-- Private global topic is visible to a user who shares a conversation with its owner.
select set_config('realtime.topic', 'user-presence:00000000-0000-4000-8000-000000000002', false);
do $$
declare visible_count integer;
begin
  select count(*) into visible_count from realtime.messages;
  if visible_count <> 1 then
    raise exception 'shared chat peer could not subscribe to global presence topic';
  end if;
end;
$$;
reset role;

-- An unrelated account cannot query last-seen for a non-peer.
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000003', false);
set role authenticated;
do $$
begin
  begin
    perform public.get_chat_last_seen('00000000-0000-4000-8000-000000000002');
    raise exception 'unrelated user unexpectedly read chat presence';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;
reset role;

do $$
declare limit_bytes bigint;
begin
  select file_size_limit into limit_bytes from storage.buckets where id = 'chat-files';
  if limit_bytes <> 2097168 then
    raise exception 'chat bucket must enforce the 2MB plaintext limit plus AES-GCM overhead';
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'realtime'
      and tablename = 'messages'
      and policyname = 'Participantes autorizados podem subscrever presença do chat'
  ) then
    raise exception 'private chat presence policy was not created';
  end if;
end;
$$;
