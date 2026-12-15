-- E2EE-safe reply references for direct chat.
-- The referenced message id is metadata; message bodies remain encrypted end-to-end.
begin;

alter table public.messages
  add column if not exists reply_to_message_id uuid
  references public.messages(id) on delete set null;

create index if not exists idx_messages_reply_to_message_id
  on public.messages(reply_to_message_id)
  where reply_to_message_id is not null;

create or replace function public.enforce_chat_reply_reference()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_parent_conversation uuid;
begin
  if new.reply_to_message_id is null then
    return new;
  end if;

  if new.reply_to_message_id = new.id then
    raise exception 'A message cannot reply to itself.'
      using errcode = '23514';
  end if;

  select m.conversation_id
    into v_parent_conversation
  from public.messages m
  where m.id = new.reply_to_message_id;

  if not found or v_parent_conversation is distinct from new.conversation_id then
    raise exception 'Reply target must belong to the same conversation.'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

revoke all on function public.enforce_chat_reply_reference() from public, anon, authenticated;

drop trigger if exists enforce_chat_reply_reference on public.messages;
create trigger enforce_chat_reply_reference
before insert or update of reply_to_message_id, conversation_id
on public.messages
for each row execute function public.enforce_chat_reply_reference();

commit;
