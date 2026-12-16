begin;

drop trigger if exists trg_create_freight_pairwise_conversations on public.freight_loads;
drop trigger if exists trg_create_p2p_support_pairwise_conversations on public.p2p_disputes;

drop function if exists private.create_freight_pairwise_conversations();
drop function if exists private.create_p2p_support_pairwise_conversations();
drop function if exists private.get_or_create_system_pair_conversation(uuid, uuid);

commit;
