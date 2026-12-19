-- Derive the handover recipient from the assigned driver profile and prevent
-- stale/invalid offline GPS samples from blocking valid samples in the same batch.

create or replace function public.submit_supplier_handover_evidence(
  p_freight_load_id uuid,
  p_recipient_name text,
  p_product_quantity_kg numeric,
  p_condition_notes text,
  p_photo_path text,
  p_supplier_signature_path text,
  p_latitude double precision default null,
  p_longitude double precision default null,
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
  v_driver_name text;
  v_evidence_id uuid;
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_product_quantity_kg is null or p_product_quantity_kg <= 0 then
    raise exception 'A valid handed-over quantity is required' using errcode = '22023';
  end if;
  if (p_latitude is null) <> (p_longitude is null)
     or (p_latitude is not null and p_latitude not between -90 and 90)
     or (p_longitude is not null and p_longitude not between -180 and 180)
     or (p_accuracy_m is not null and p_accuracy_m not between 0 and 100000) then
    raise exception 'Invalid handover GPS coordinates' using errcode = '22023';
  end if;
  if p_photo_path is null or p_supplier_signature_path is null
     or p_photo_path not like p_freight_load_id::text || '/' || v_actor::text || '/%'
     or p_supplier_signature_path not like p_freight_load_id::text || '/' || v_actor::text || '/%' then
    raise exception 'Invalid handover evidence storage paths' using errcode = '22023';
  end if;

  select fl.* into v_load
  from public.freight_loads fl
  where fl.id = p_freight_load_id
  for update;
  if not found then
    raise exception 'Freight load not found' using errcode = 'P0002';
  end if;
  if v_load.supplier_id is distinct from v_actor then
    raise exception 'Only the assigned supplier can issue the handover receipt' using errcode = '42501';
  end if;
  if v_load.status <> 'at_pickup' or v_load.driver_id is null then
    raise exception 'The assigned driver must be at the pickup point before handover' using errcode = '42501';
  end if;
  if v_load.vehicle_id is null then
    raise exception 'The driver must have an assigned vehicle before handover' using errcode = '42501';
  end if;

  select nullif(btrim(u.full_name), '') into v_driver_name
  from public.users u
  where u.id = v_load.driver_id;
  if v_driver_name is null then
    raise exception 'The assigned driver profile has no registered full name' using errcode = '23514';
  end if;

  if v_load.pre_order_id is not null and not exists (
    select 1 from public.pre_orders po
    where po.id = v_load.pre_order_id
      and po.payment_status = 'paid'
  ) then
    raise exception 'The order must be paid before the supplier hands over the load' using errcode = '42501';
  end if;
  if v_load.pre_order_id is not null and v_load.driver_quote_status is distinct from 'approved' then
    raise exception 'The buyer must approve the freight quote before handover' using errcode = '42501';
  end if;
  if exists (select 1 from public.freight_handover_evidence e where e.freight_load_id = v_load.id) then
    raise exception 'A supplier handover receipt already exists for this load' using errcode = '23505';
  end if;
  if not exists (
    select 1 from storage.objects so
    where so.bucket_id = 'freight-handover-evidence' and so.name = p_photo_path
  ) or not exists (
    select 1 from storage.objects so
    where so.bucket_id = 'freight-handover-evidence' and so.name = p_supplier_signature_path
  ) then
    raise exception 'Handover photo and supplier signature must be uploaded first' using errcode = '22023';
  end if;

  insert into public.freight_handover_evidence (
    freight_load_id, supplier_id, driver_id, vehicle_id, recipient_name,
    product_quantity_kg, condition_notes, photo_path, supplier_signature_path,
    latitude, longitude, accuracy_m
  ) values (
    v_load.id, v_actor, v_load.driver_id, v_load.vehicle_id, v_driver_name,
    p_product_quantity_kg, nullif(btrim(coalesce(p_condition_notes, '')), ''),
    p_photo_path, p_supplier_signature_path, p_latitude, p_longitude, p_accuracy_m
  ) returning id into v_evidence_id;

  update public.freight_loads
  set supplier_handover_confirmed_at = now(),
      updated_at = now()
  where id = v_load.id and status = 'at_pickup';

  insert into public.freight_load_events (freight_load_id, actor_id, event_type)
  values (v_load.id, v_actor, 'supplier_handover');

  return v_evidence_id;
end;
$function$;

revoke all on function public.submit_supplier_handover_evidence(
  uuid, text, numeric, text, text, text, double precision, double precision, double precision
) from public, anon;
grant execute on function public.submit_supplier_handover_evidence(
  uuid, text, numeric, text, text, text, double precision, double precision, double precision
) to authenticated;

create or replace function public.record_freight_load_location_batch(
  p_freight_load_id uuid,
  p_device_id uuid,
  p_samples jsonb
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_sample record;
  v_load public.freight_loads%rowtype;
  v_inserted uuid;
  v_accepted integer := 0;
  v_count integer;
begin
  if v_actor is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_device_id is null or jsonb_typeof(p_samples) is distinct from 'array' then
    raise exception 'A device identifier and sample array are required' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(p_samples);
  if v_count < 1 or v_count > 100 then
    raise exception 'A location batch must contain between 1 and 100 samples' using errcode = '22023';
  end if;

  select fl.* into v_load
  from public.freight_loads fl
  where fl.id = p_freight_load_id
    and fl.driver_id = v_actor
    and fl.supplier_handover_confirmed_at is not null
    and fl.driver_pickup_confirmed_at is not null
    and (
      fl.status = 'in_transit'
      or (fl.status = 'delivered' and fl.driver_delivery_confirmed_at is not null)
    );
  if not found then
    raise exception 'Only the assigned driver can synchronize locations after confirmed handover and pickup' using errcode = '42501';
  end if;

  for v_sample in
    select *
    from jsonb_to_recordset(p_samples) as x(
      client_event_id uuid,
      device_sequence bigint,
      captured_at timestamptz,
      latitude double precision,
      longitude double precision,
      accuracy_m double precision,
      speed_mps double precision,
      heading_deg double precision
    )
    order by captured_at asc nulls last, device_sequence asc nulls last
  loop
    -- Invalid or stale offline samples are discarded individually. They must
    -- not poison an otherwise valid batch and permanently stop live tracking.
    if v_sample.client_event_id is null
       or v_sample.device_sequence is null or v_sample.device_sequence < 1
       or v_sample.captured_at is null
       or v_sample.captured_at > now() + interval '5 minutes'
       or v_sample.captured_at < now() - interval '30 days'
       or v_sample.captured_at < coalesce(v_load.in_transit_at, v_load.accepted_at, v_load.created_at) - interval '5 minutes'
       or (v_load.delivered_at is not null and v_sample.captured_at > v_load.delivered_at)
       or v_sample.latitude is null or v_sample.latitude not between -90 and 90
       or v_sample.longitude is null or v_sample.longitude not between -180 and 180
       or (v_sample.accuracy_m is not null and v_sample.accuracy_m not between 0 and 100000)
       or (v_sample.speed_mps is not null and v_sample.speed_mps not between 0 and 100)
       or (v_sample.heading_deg is not null and v_sample.heading_deg not between 0 and 359.999999) then
      continue;
    end if;

    insert into public.freight_load_location_history (
      freight_load_id, latitude, longitude, accuracy_m, speed_mps, heading_deg,
      client_event_id, device_id, device_sequence, captured_at, received_at
    ) values (
      p_freight_load_id, v_sample.latitude, v_sample.longitude, v_sample.accuracy_m,
      v_sample.speed_mps, v_sample.heading_deg, v_sample.client_event_id,
      p_device_id, v_sample.device_sequence, v_sample.captured_at, now()
    )
    on conflict do nothing
    returning id into v_inserted;

    if v_inserted is not null then
      v_accepted := v_accepted + 1;
      insert into public.freight_load_locations (
        freight_load_id, latitude, longitude, accuracy_m, speed_mps, heading_deg,
        captured_at, received_at, recorded_at
      ) values (
        p_freight_load_id, v_sample.latitude, v_sample.longitude, v_sample.accuracy_m,
        v_sample.speed_mps, v_sample.heading_deg, v_sample.captured_at, now(), now()
      )
      on conflict (freight_load_id) do update
      set latitude = excluded.latitude,
          longitude = excluded.longitude,
          accuracy_m = excluded.accuracy_m,
          speed_mps = excluded.speed_mps,
          heading_deg = excluded.heading_deg,
          captured_at = excluded.captured_at,
          received_at = excluded.received_at,
          recorded_at = now()
      where excluded.captured_at >= public.freight_load_locations.captured_at;
    end if;
    v_inserted := null;
  end loop;

  return v_accepted;
end;
$function$;

revoke all on function public.record_freight_load_location_batch(uuid, uuid, jsonb) from public, anon;
grant execute on function public.record_freight_load_location_batch(uuid, uuid, jsonb) to authenticated;
