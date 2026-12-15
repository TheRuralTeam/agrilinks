-- Persistent per-user chat deletion ("delete for me").
-- The original E2EE message and encrypted attachment objects remain available to the other participant.
begin;

create table if not exists public.chat_message_hidden (
  user_id uuid not null references auth.users(id) on delete cascade,
  message_id uuid not null references public.messages(id) on delete cascade,
  hidden_at timestamptz not null default now(),
  primary key (user_id, message_id)
);

alter table public.chat_message_hidden enable row level security;
revoke all on public.chat_message_hidden from public, anon, authenticated;

create policy "Users can read their own hidden chat messages"
  on public.chat_message_hidden for select to authenticated
  using (user_id = auth.uid());
grant select on public.chat_message_hidden to authenticated;

-- Publish per-user hide events so the user's other active devices can update immediately.
do $publication$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'chat_message_hidden'
    ) then
    execute 'alter publication supabase_realtime add table public.chat_message_hidden';
  end if;
end;
$publication$;

-- Remove a política permissiva legada: políticas permissivas PostgreSQL são combinadas com OR.
-- Sem esta remoção, a política nova não conseguiria ocultar mensagens ao próprio utilizador.
drop policy if exists "Usuários podem ver mensagens enviadas ou recebidas" on public.messages;
drop policy if exists "Participantes podem ler as suas mensagens" on public.messages;
create policy "Participantes podem ler as suas mensagens"
  on public.messages for select to authenticated
  using (
    (
      auth.uid() = sender_id
      or auth.uid() = receiver_id
      or exists (
        select 1 from public.conversations c
        where c.id = messages.conversation_id
          and (auth.uid() = c.user_id or auth.uid() = c.participant_id or auth.uid() = c.peer_user_id)
      )
    )
    and not exists (
      select 1 from public.chat_message_hidden h
      where h.message_id = messages.id and h.user_id = auth.uid()
    )
  );

create or replace function public.hide_chat_message_for_me(p_message_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null or p_message_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.messages m
    where m.id = p_message_id
      and (m.sender_id = v_actor or m.receiver_id = v_actor)
  ) then
    raise exception 'Message is not available to this user' using errcode = '42501';
  end if;

  insert into public.chat_message_hidden(user_id, message_id)
  values (v_actor, p_message_id)
  on conflict (user_id, message_id) do nothing;

  return true;
end;
$$;

revoke all on function public.hide_chat_message_for_me(uuid) from public, anon;
grant execute on function public.hide_chat_message_for_me(uuid) to authenticated;

commit;
