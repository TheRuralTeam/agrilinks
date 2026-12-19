-- Freight lifecycle alerts belong in the AgriLink notification centre, not email.
begin;

-- Retire the legacy direct freight email fan-out.
drop trigger if exists email_freight_status_changed on public.freight_loads;

-- Keep email notifications for unrelated product/account events, but never mirror
-- freight/marketplace transport notifications into the email outbox.
create or replace function public.enqueue_notification_email()
returns trigger
language plpgsql
security definer
set search_path = 'public', 'pg_temp'
as $function$
declare
  v_email text;
begin
  if new.type in (
    'pre_order_accepted',
    'freight_phase',
    'freight_load',
    'freight_quote',
    'freight_quote_update',
    'freight_quote_approved'
  ) then
    return new;
  end if;

  select u.email into v_email
  from public.users u
  where u.id = new.user_id;

  if v_email is not null and btrim(v_email) <> '' then
    insert into public.email_outbox(dedupe_key, recipient, subject, payload)
    values (
      'notification:' || new.id::text,
      lower(btrim(v_email)),
      new.title,
      jsonb_build_object(
        'full_name', (select u.full_name from public.users u where u.id = new.user_id),
        'title', new.title,
        'message', new.message,
        'notification_id', new.id,
        'metadata', coalesce(new.metadata, '{}'::jsonb)
      )
    )
    on conflict (dedupe_key) do nothing;
  end if;

  return new;
end;
$function$;

-- Driver assignment is already notified by respond_to_freight_proposal().
-- Keep this phase trigger focused on the supplier to avoid duplicate alerts.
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

commit;
