-- Complete the marketplace freight proposal lifecycle in the same transaction:
-- buyer selects -> supplier approves/rejects -> on approval validate and assign driver.
create or replace function public.select_freight_proposal(p_proposal_id uuid)
returns table(id uuid,status text)
language plpgsql security definer set search_path = ''
as $function$
declare actor_id uuid:=auth.uid(); proposal_row public.freight_load_proposals%rowtype; load_row public.freight_loads%rowtype;
begin
  if actor_id is null then raise exception 'Authentication required' using errcode='42501'; end if;
  select fp.* into proposal_row from public.freight_load_proposals fp where fp.id=p_proposal_id for update;
  if not found or proposal_row.buyer_id is distinct from actor_id then raise exception 'Only the buyer can select this freight proposal' using errcode='42501'; end if;
  select fl.* into load_row from public.freight_loads fl where fl.id=proposal_row.freight_load_id for update;
  if not found or load_row.status::text not in ('open','available','agendado') or load_row.driver_id is not null then raise exception 'Freight load is no longer available' using errcode='40001'; end if;
  if not exists(select 1 from public.pre_orders po where po.id=proposal_row.pre_order_id and po.status='accepted' and coalesce(po.payment_status,'unpaid')='unpaid') then raise exception 'The order is not eligible for freight proposals' using errcode='40001'; end if;
  if proposal_row.status='pending' then
    update public.freight_load_proposals fp set status='pending',updated_at=now() where fp.freight_load_id=proposal_row.freight_load_id and fp.buyer_id=actor_id and fp.status='selected' and fp.id<>proposal_row.id;
    update public.freight_load_proposals fp set status='selected',selected_at=coalesce(fp.selected_at,now()),updated_at=now() where fp.id=proposal_row.id;
    insert into public.freight_load_proposal_events(proposal_id,freight_load_id,actor_id,event_type,revision,metadata) values(proposal_row.id,proposal_row.freight_load_id,actor_id,'selected',proposal_row.revision,jsonb_build_object('price',proposal_row.price));
  elsif proposal_row.status<>'selected' then raise exception 'This proposal can no longer be selected' using errcode='40001'; end if;
  return query select proposal_row.id,'selected'::text;
end;
$function$;

create or replace function public.respond_to_freight_proposal(p_proposal_id uuid,p_approved boolean)
returns table(id uuid,status text)
language plpgsql security definer set search_path = ''
as $function$
declare actor_id uuid:=auth.uid(); proposal_row public.freight_load_proposals%rowtype; load_row public.freight_loads%rowtype; next_status text;
begin
  if actor_id is null then raise exception 'Authentication required' using errcode='42501'; end if;
  if p_approved is null then raise exception 'A supplier decision is required'; end if;
  select fp.* into proposal_row from public.freight_load_proposals fp where fp.id=p_proposal_id for update;
  if not found or proposal_row.supplier_id is distinct from actor_id then raise exception 'Only the supplier can respond to this freight proposal' using errcode='42501'; end if;
  if proposal_row.status<>'selected' then raise exception 'Only a buyer-selected proposal can be approved or rejected' using errcode='40001'; end if;
  select fl.* into load_row from public.freight_loads fl where fl.id=proposal_row.freight_load_id for update;
  if not found then raise exception 'Freight load not found'; end if;
  if p_approved then
    if load_row.status::text not in ('open','available','agendado') or load_row.driver_id is not null then raise exception 'Freight load is no longer available' using errcode='40001'; end if;
    if not exists(select 1 from public.pre_orders po where po.id=proposal_row.pre_order_id and po.status='accepted' and coalesce(po.payment_status,'unpaid')='unpaid') then raise exception 'The order is no longer eligible for freight assignment' using errcode='40001'; end if;
    if not exists(select 1 from public.driver_vehicles v where v.id=proposal_row.vehicle_id and v.driver_id=proposal_row.driver_id and v.is_active and v.verification_status='approved' and v.capacity_kg>=load_row.weight_kg and v.brakes_ok and v.tires_ok and v.lights_ok and v.body_condition<>'needs_attention' and v.maintenance_valid_until>=current_date and v.inspection_valid_until>=current_date and v.insurance_valid_until>=current_date) then raise exception 'The proposed vehicle is no longer eligible' using errcode='40001'; end if;
    update public.freight_load_proposals fp set status='approved',supplier_responded_at=now(),updated_at=now() where fp.id=proposal_row.id;
    insert into public.freight_load_proposal_events(proposal_id,freight_load_id,actor_id,event_type,revision,metadata) values(proposal_row.id,proposal_row.freight_load_id,actor_id,'supplier_approved',proposal_row.revision,jsonb_build_object('price',proposal_row.price));
    update public.freight_loads fl set driver_id=proposal_row.driver_id,vehicle_id=proposal_row.vehicle_id,driver_vehicle_id=proposal_row.vehicle_id,offered_price=proposal_row.price,driver_offered_price=proposal_row.price,driver_price_method=proposal_row.price_method,driver_quote_status='approved',buyer_quote_approved=true,supplier_quote_approved=true,currency=proposal_row.currency,status='accepted',accepted_at=now()
    where fl.id=proposal_row.freight_load_id and fl.driver_id is null and fl.status::text in ('open','available','agendado');
    if not found then raise exception 'Freight load was assigned to another driver' using errcode='40001'; end if;
    insert into public.freight_load_events(freight_load_id,actor_id,event_type) values(proposal_row.freight_load_id,actor_id,'accepted');
    update public.freight_load_proposals fp set status='superseded',updated_at=now() where fp.freight_load_id=proposal_row.freight_load_id and fp.id<>proposal_row.id and fp.status in ('pending','selected');
    next_status:='approved';
  else
    update public.freight_load_proposals fp set status='rejected',supplier_responded_at=now(),updated_at=now() where fp.id=proposal_row.id;
    insert into public.freight_load_proposal_events(proposal_id,freight_load_id,actor_id,event_type,revision,metadata) values(proposal_row.id,proposal_row.freight_load_id,actor_id,'supplier_rejected',proposal_row.revision,jsonb_build_object('price',proposal_row.price));
    next_status:='rejected';
  end if;
  return query select proposal_row.id,next_status;
end;
$function$;
revoke all on function public.select_freight_proposal(uuid) from public,anon;
grant execute on function public.select_freight_proposal(uuid) to authenticated;
revoke all on function public.respond_to_freight_proposal(uuid,boolean) from public,anon;
grant execute on function public.respond_to_freight_proposal(uuid,boolean) to authenticated;
