-- Fix PL/pgSQL output-column ambiguity in buyer proposal selection.
-- Selection is transactional and does not assign the load until supplier approval.

create or replace function public.select_freight_proposal(p_proposal_id uuid)
returns table(id uuid, status text)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor_id uuid := auth.uid();
  proposal_row public.freight_load_proposals%rowtype;
  load_row public.freight_loads%rowtype;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  select fp.* into proposal_row
  from public.freight_load_proposals as fp
  where fp.id = p_proposal_id
  for update;

  if not found or proposal_row.buyer_id is distinct from actor_id then
    raise exception 'Only the buyer can select this freight proposal' using errcode = '42501';
  end if;

  select fl.* into load_row
  from public.freight_loads as fl
  where fl.id = proposal_row.freight_load_id
  for update;

  if not found
     or load_row.status::text not in ('open', 'available', 'agendado')
     or load_row.driver_id is not null then
    raise exception 'Freight load is no longer available' using errcode = '40001';
  end if;

  if not exists (
    select 1 from public.pre_orders as po
    where po.id = proposal_row.pre_order_id
      and po.status = 'accepted'
      and coalesce(po.payment_status, 'unpaid') = 'unpaid'
  ) then
    raise exception 'The order is not eligible for freight proposals' using errcode = '40001';
  end if;

  if proposal_row.status = 'pending' then
    update public.freight_load_proposals as fp
       set status = 'pending', updated_at = now()
     where fp.freight_load_id = proposal_row.freight_load_id
       and fp.buyer_id = actor_id
       and fp.status = 'selected'
       and fp.id <> proposal_row.id;

    update public.freight_load_proposals as fp
       set status = 'selected', updated_at = now()
     where fp.id = proposal_row.id;

    insert into public.freight_load_proposal_events (
      proposal_id, freight_load_id, actor_id, event_type, revision, metadata
    ) values (
      proposal_row.id, proposal_row.freight_load_id, actor_id,
      'buyer_selected', proposal_row.revision,
      jsonb_build_object('price', proposal_row.price)
    );
  elsif proposal_row.status <> 'selected' then
    raise exception 'This proposal can no longer be selected' using errcode = '40001';
  end if;

  return query select proposal_row.id, 'selected'::text;
end;
$function$;

revoke all on function public.select_freight_proposal(uuid) from public, anon;
grant execute on function public.select_freight_proposal(uuid) to authenticated;
