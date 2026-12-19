-- In-app notifications for every material freight phase and resilient delivery proof.
begin;

-- GPS enriches the delivery note but must not block a real delivery when the
-- driver's browser/device denies location access.
alter table public.freight_delivery_evidence
  alter column latitude drop not null,
  alter column longitude drop not null;
alter table public.freight_delivery_evidence
  drop constraint if exists freight_delivery_evidence_gps_pair_check;
alter table public.freight_delivery_evidence
  add constraint freight_delivery_evidence_gps_pair_check
  check ((latitude is null) = (longitude is null));

create or replace function public.submit_freight_delivery_evidence(
  p_freight_load_id uuid,
  p_recipient_name text,
  p_photo_path text,
  p_signature_path text,
  p_latitude double precision,
  p_longitude double precision,
  p_accuracy_m double precision default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_load public.freight_loads%rowtype;
  v_evidence_id uuid;
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_recipient_name is null or char_length(btrim(p_recipient_name)) not between 2 and 160 then
    raise exception 'Recipient name is required' using errcode = '22023';
  end if;
  if (p_latitude is null) <> (p_longitude is null)
     or (p_latitude is not null and p_latitude not between -90 and 90)
     or (p_longitude is not null and p_longitude not between -180 and 180)
     or (p_accuracy_m is not null and p_accuracy_m not between 0 and 100000) then
    raise exception 'Delivery GPS coordinates are invalid or incomplete' using errcode = '22023';
  end if;
  if p_photo_path is null or p_signature_path is null
     or p_photo_path not like p_freight_load_id::text || '/' || v_actor::text || '/%'
     or p_signature_path not like p_freight_load_id::text || '/' || v_actor::text || '/%' then
    raise exception 'Invalid evidence storage paths' using errcode = '22023';
  end if;

  select fl.* into v_load
  from public.freight_loads fl
  where fl.id = p_freight_load_id
  for update;
  if not found then
    raise exception 'Freight load not found' using errcode = 'P0002';
  end if;
  if v_load.driver_id is distinct from v_actor or v_load.status <> 'in_transit' then
    raise exception 'Only the assigned driver can submit proof for an in-transit load' using errcode = '42501';
  end if;
  if exists (select 1 from public.freight_delivery_evidence de where de.freight_load_id = v_load.id) then
    raise exception 'Delivery evidence has already been submitted' using errcode = '23505';
  end if;
  if not exists (
    select 1 from storage.objects so
    where so.bucket_id = 'freight-delivery-evidence' and so.name = p_photo_path
  ) or not exists (
    select 1 from storage.objects so
    where so.bucket_id = 'freight-delivery-evidence' and so.name = p_signature_path
  ) then
    raise exception 'Both the delivery photo and recipient signature must be uploaded first' using errcode = '22023';
  end if;

  insert into public.freight_delivery_evidence (
    freight_load_id, driver_id, recipient_name, photo_path, signature_path,
    latitude, longitude, accuracy_m
  ) values (
    v_load.id, v_actor, btrim(p_recipient_name), p_photo_path, p_signature_path,
    p_latitude, p_longitude, p_accuracy_m
  ) returning id into v_evidence_id;

  update public.freight_loads
  set status = 'delivered',
      delivered_at = coalesce(delivered_at, now()),
      driver_delivery_confirmed_at = coalesce(driver_delivery_confirmed_at, now()),
      updated_at = now()
  where id = v_load.id and status = 'in_transit';

  if not found then
    raise exception 'Freight load changed while delivery proof was being submitted' using errcode = '40001';
  end if;

  insert into public.freight_load_events (freight_load_id, actor_id, event_type)
  values (v_load.id, v_actor, 'driver_delivery');

  return v_evidence_id;
end;
$function$;

revoke all on function public.submit_freight_delivery_evidence(uuid,text,text,text,double precision,double precision,double precision) from public, anon;
grant execute on function public.submit_freight_delivery_evidence(uuid,text,text,text,double precision,double precision,double precision) to authenticated;

-- Internal notification idempotency: one notification per participant and phase.
create unique index if not exists notifications_agrilink_freight_phase_event_uidx
  on public.notifications ((metadata ->> 'event_key'))
  where (metadata ->> 'event_key') like 'agrilink_freight:%';

create or replace function private.enqueue_freight_phase_notification(
  p_user_id uuid,
  p_type text,
  p_title text,
  p_message text,
  p_freight_load_id uuid,
  p_phase text,
  p_path text
)
returns void
language sql
security definer
set search_path = ''
as $function$
  insert into public.notifications (user_id, type, title, message, metadata)
  select p_user_id, p_type, p_title, p_message,
    jsonb_build_object(
      'freight_load_id', p_freight_load_id,
      'phase', p_phase,
      'event_key', 'agrilink_freight:' || p_freight_load_id::text || ':' || p_phase || ':' || p_user_id::text,
      'path', p_path
    )
  where p_user_id is not null
  on conflict do nothing;
$function$;

revoke all on function private.enqueue_freight_phase_notification(uuid,text,text,text,uuid,text,text) from public, anon, authenticated;

-- Fan out the operational journey to the assigned supplier and driver only.
create or replace function public.notify_freight_participants_of_phase()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.status is distinct from old.status then
    if new.status = 'accepted' then
      perform private.enqueue_freight_phase_notification(
        new.supplier_id, 'freight_phase', 'Motorista atribuído à carga',
        'A carga foi atribuída a um motorista. Acompanhe a preparação da recolha no AgriLink.',
        new.id, 'driver_assigned_supplier', '/perfil?tab=orders');
      perform private.enqueue_freight_phase_notification(
        new.driver_id, 'freight_phase', 'Carga atribuída a ti',
        'A tua proposta foi aceite e a carga foi atribuída. Consulta as condições e acompanha as próximas etapas.',
        new.id, 'driver_assigned_driver', '/cargas');
    elsif new.status = 'at_pickup' then
      perform private.enqueue_freight_phase_notification(
        new.supplier_id, 'freight_phase', 'Motorista chegou ao ponto de recolha',
        'O motorista registou a chegada. Confirma a entrega dos produtos e a documentação no AgriLink.',
        new.id, 'driver_arrived_pickup', '/perfil?tab=orders');
    elsif new.status = 'in_transit' then
      perform private.enqueue_freight_phase_notification(
        new.supplier_id, 'freight_phase', 'Carga em trânsito',
        'O motorista confirmou a recolha e iniciou o transporte. Acompanha o percurso no AgriLink.',
        new.id, 'freight_in_transit_supplier', '/perfil?tab=orders');
    elsif new.status = 'delivered' then
      perform private.enqueue_freight_phase_notification(
        new.supplier_id, 'freight_phase', 'Motorista registou a entrega',
        'A nota de entrega foi registada. Aguarda a confirmação de recepção do comprador.',
        new.id, 'driver_delivery_supplier', '/perfil?tab=orders');
      perform private.enqueue_freight_phase_notification(
        new.driver_id, 'freight_phase', 'Nota de entrega registada',
        'A tua nota de entrega foi guardada. O processo aguarda a confirmação de recepção do comprador.',
        new.id, 'driver_delivery_driver', '/cargas');
    end if;
  end if;

  if new.supplier_handover_confirmed_at is distinct from old.supplier_handover_confirmed_at
     and new.supplier_handover_confirmed_at is not null then
    perform private.enqueue_freight_phase_notification(
      new.driver_id, 'freight_phase', 'Fornecedor confirmou a entrega da carga',
      'O fornecedor confirmou a passagem dos produtos. Regista a recolha para iniciar o trânsito.',
      new.id, 'supplier_handover_driver', '/cargas');
  end if;

  if new.buyer_receipt_confirmed_at is distinct from old.buyer_receipt_confirmed_at
     and new.buyer_receipt_confirmed_at is not null then
    perform private.enqueue_freight_phase_notification(
      new.supplier_id, 'freight_phase', 'Entrega concluída pelo comprador',
      'O comprador confirmou a recepção. A operação de transporte foi concluída.',
      new.id, 'buyer_receipt_supplier', '/perfil?tab=orders');
    perform private.enqueue_freight_phase_notification(
      new.driver_id, 'freight_phase', 'Entrega confirmada pelo comprador',
      'O comprador confirmou a recepção. A tua entrega foi concluída no AgriLink.',
      new.id, 'buyer_receipt_driver', '/cargas');
  end if;

  return new;
end;
$function$;

revoke all on function public.notify_freight_participants_of_phase() from public, anon, authenticated;
drop trigger if exists trg_notify_freight_participants_of_phase on public.freight_loads;
create trigger trg_notify_freight_participants_of_phase
after update of status, supplier_handover_confirmed_at, buyer_receipt_confirmed_at
on public.freight_loads
for each row
when (
  old.status is distinct from new.status
  or old.supplier_handover_confirmed_at is distinct from new.supplier_handover_confirmed_at
  or old.buyer_receipt_confirmed_at is distinct from new.buyer_receipt_confirmed_at
)
execute function public.notify_freight_participants_of_phase();

-- Notify both operational participants when the central AgriLink payment is confirmed.
create or replace function public.notify_freight_participants_payment_confirmed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_load record;
begin
  if new.payment_status is distinct from 'paid'
     or old.payment_status is not distinct from 'paid' then
    return new;
  end if;

  for v_load in
    select fl.id, fl.driver_id, fl.supplier_id
    from public.freight_loads fl
    where fl.pre_order_id = new.id
  loop
    perform private.enqueue_freight_phase_notification(
      v_load.supplier_id, 'freight_phase', 'Pagamento confirmado pela AgriLink',
      'O recebimento do pagamento foi confirmado. Podes acompanhar a preparação da recolha.',
      v_load.id, 'payment_confirmed_supplier', '/perfil?tab=orders');
    perform private.enqueue_freight_phase_notification(
      v_load.driver_id, 'freight_phase', 'Pagamento confirmado pela AgriLink',
      'O pagamento da operação foi confirmado. Consulta a carga e acompanha a preparação da recolha.',
      v_load.id, 'payment_confirmed_driver', '/cargas');
  end loop;

  return new;
end;
$function$;

revoke all on function public.notify_freight_participants_payment_confirmed() from public, anon, authenticated;
drop trigger if exists trg_notify_freight_participants_payment_confirmed on public.pre_orders;
create trigger trg_notify_freight_participants_payment_confirmed
after update of payment_status on public.pre_orders
for each row
when (new.payment_status = 'paid' and old.payment_status is distinct from new.payment_status)
execute function public.notify_freight_participants_payment_confirmed();

-- Email verification is not a prerequisite for an in-app notification.
create or replace function public.notify_verified_drivers_of_preorder_load()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.pre_order_id is null or new.status <> 'available' then
    return new;
  end if;

  insert into public.notifications (user_id, type, title, message, metadata)
  select u.id, 'freight_load', 'Nova pré-compra para transporte',
    format('O produto %s tem um pedido aceite de %s kg, de %s para %s. Abre Cargas para rever a rota e apresentar o teu preço.',
      new.product_name, to_char(new.weight_kg, 'FM999G999G999G990D00'), new.origin_label, new.destination_label),
    jsonb_build_object('pre_order_id', new.pre_order_id, 'freight_load_id', new.id, 'path', '/cargas')
  from public.users u
  where u.user_type::text = 'motorista'
    and u.load_capacity_kg is not null
    and u.load_capacity_kg > 0
    and u.load_capacity_kg >= new.weight_kg
    and u.id <> new.created_by;

  return new;
end;
$function$;

revoke all on function public.notify_verified_drivers_of_preorder_load() from public, anon, authenticated;

commit;
