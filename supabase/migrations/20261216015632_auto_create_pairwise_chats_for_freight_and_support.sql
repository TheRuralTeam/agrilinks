begin;

create or replace function private.get_or_create_system_pair_conversation(
  p_user_id uuid,
  p_other_user_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_low uuid;
  v_high uuid;
  v_pair_key text;
  v_conversation_id uuid;
begin
  if p_user_id is null or p_other_user_id is null or p_user_id = p_other_user_id then
    raise exception 'INVALID_SYSTEM_CHAT_PARTICIPANTS';
  end if;
  if not exists (select 1 from public.users where id = p_user_id)
    or not exists (select 1 from public.users where id = p_other_user_id) then
    raise exception 'SYSTEM_CHAT_PARTICIPANT_NOT_FOUND';
  end if;

  v_low := least(p_user_id, p_other_user_id);
  v_high := greatest(p_user_id, p_other_user_id);
  v_pair_key := v_low::text || ':' || v_high::text;
  perform pg_advisory_xact_lock(hashtextextended(v_pair_key, 0));

  select c.id into v_conversation_id
  from public.conversations c
  where
    (c.user_id = v_low and c.participant_id = v_high)
    or (c.user_id = v_high and c.participant_id = v_low)
    or (c.user_id = v_low and c.peer_user_id = v_high)
    or (c.user_id = v_high and c.peer_user_id = v_low)
    or exists (
      select 1 from public.messages m
      where m.conversation_id = c.id
        and (
          (m.sender_id = v_low and m.receiver_id = v_high)
          or (m.sender_id = v_high and m.receiver_id = v_low)
        )
    )
  order by c.last_timestamp desc nulls last, c.created_at asc
  limit 1;

  if v_conversation_id is null then
    insert into public.conversations (
      user_id, participant_id, peer_user_id, title, last_timestamp, unread_count
    ) values (
      v_low, v_high, v_high, 'Conversa', now(), 0
    ) returning id into v_conversation_id;
  end if;

  return v_conversation_id;
end;
$function$;

revoke all on function private.get_or_create_system_pair_conversation(uuid, uuid) from public, anon, authenticated;

create or replace function private.create_freight_pairwise_conversations()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_buyer_driver_conversation uuid;
  v_supplier_driver_conversation uuid;
begin
  if new.driver_id is null or new.driver_id is not distinct from old.driver_id then
    return new;
  end if;
  if new.buyer_id is null or new.supplier_id is null then
    raise exception 'FREIGHT_CHAT_PARTICIPANTS_REQUIRED';
  end if;

  v_buyer_driver_conversation := private.get_or_create_system_pair_conversation(new.buyer_id, new.driver_id);
  v_supplier_driver_conversation := private.get_or_create_system_pair_conversation(new.supplier_id, new.driver_id);

  insert into public.audit_logs(event_type, action, user_id, details)
  values (
    'FREIGHT_CONVERSATIONS_CREATED',
    'AUTO_CREATE_DRIVER_PAIRWISE_CHATS',
    coalesce(auth.uid(), new.supplier_id),
    jsonb_build_object(
      'freight_load_id', new.id,
      'buyer_driver_conversation_id', v_buyer_driver_conversation,
      'supplier_driver_conversation_id', v_supplier_driver_conversation
    )
  );

  return new;
end;
$function$;

revoke all on function private.create_freight_pairwise_conversations() from public, anon, authenticated;

drop trigger if exists trg_create_freight_pairwise_conversations on public.freight_loads;
create trigger trg_create_freight_pairwise_conversations
after update of driver_id on public.freight_loads
for each row
when (new.driver_id is not null and new.driver_id is distinct from old.driver_id)
execute function private.create_freight_pairwise_conversations();

create or replace function private.create_p2p_support_pairwise_conversations()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_buyer_id uuid;
  v_beneficiary_user_id uuid;
  v_buyer_support_conversation uuid;
  v_beneficiary_support_conversation uuid;
begin
  if new.assigned_to is null or new.assigned_to is not distinct from old.assigned_to then
    return new;
  end if;

  select o.buyer_id, b.user_id
  into v_buyer_id, v_beneficiary_user_id
  from public.p2p_orders o
  left join public.p2p_beneficiaries b on b.id = o.beneficiary_id
  where o.id = new.p2p_order_id;

  if v_buyer_id is null then raise exception 'P2P_SUPPORT_CHAT_BUYER_REQUIRED'; end if;

  v_buyer_support_conversation := private.get_or_create_system_pair_conversation(v_buyer_id, new.assigned_to);
  if v_beneficiary_user_id is not null and v_beneficiary_user_id is distinct from new.assigned_to then
    v_beneficiary_support_conversation := private.get_or_create_system_pair_conversation(v_beneficiary_user_id, new.assigned_to);
  end if;

  insert into public.p2p_transaction_events (
    p2p_order_id, event_type, from_status, to_status, actor_id, metadata
  ) values (
    new.p2p_order_id,
    'p2p.dispute.support_conversations_created',
    'disputed',
    'disputed',
    coalesce(auth.uid(), new.assigned_to),
    jsonb_build_object(
      'dispute_id', new.id,
      'assigned_to', new.assigned_to,
      'buyer_support_conversation_id', v_buyer_support_conversation,
      'beneficiary_support_conversation_id', v_beneficiary_support_conversation
    )
  );

  return new;
end;
$function$;

revoke all on function private.create_p2p_support_pairwise_conversations() from public, anon, authenticated;

drop trigger if exists trg_create_p2p_support_pairwise_conversations on public.p2p_disputes;
create trigger trg_create_p2p_support_pairwise_conversations
after update of assigned_to on public.p2p_disputes
for each row
when (new.assigned_to is not null and new.assigned_to is distinct from old.assigned_to)
execute function private.create_p2p_support_pairwise_conversations();

commit;
