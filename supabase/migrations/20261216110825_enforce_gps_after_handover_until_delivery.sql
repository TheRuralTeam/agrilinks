-- GPS collection starts only after supplier handover and driver pickup, and live writes stop at driver delivery.
create or replace function public.record_freight_load_location(
  p_freight_load_id uuid,
  p_latitude double precision,
  p_longitude double precision,
  p_accuracy_m double precision,
  p_speed_mps double precision,
  p_heading_deg double precision,
  p_record_history boolean
) returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_history_id uuid;
begin
  if auth.uid() is null or not exists (
    select 1 from public.freight_loads as load
    where load.id = p_freight_load_id
      and load.driver_id = auth.uid()
      and load.status = 'in_transit'
      and load.supplier_handover_confirmed_at is not null
      and load.driver_pickup_confirmed_at is not null
      and load.driver_delivery_confirmed_at is null
  ) then
    raise exception 'GPS sharing is allowed only for the assigned driver after confirmed handover and pickup, until delivery'
      using errcode = '42501';
  end if;
  if p_latitude is null or p_longitude is null or p_latitude < -90 or p_latitude > 90 or p_longitude < -180 or p_longitude > 180 then
    raise exception 'Invalid GPS coordinates' using errcode = '22023';
  end if;
  if p_accuracy_m is not null and (p_accuracy_m < 0 or p_accuracy_m > 100000) then raise exception 'Invalid GPS accuracy' using errcode = '22023'; end if;
  if p_speed_mps is not null and (p_speed_mps < 0 or p_speed_mps > 100) then raise exception 'Invalid GPS speed' using errcode = '22023'; end if;
  if p_heading_deg is not null and (p_heading_deg < 0 or p_heading_deg >= 360) then raise exception 'Invalid GPS heading' using errcode = '22023'; end if;
  if p_record_history then
    insert into public.freight_load_location_history (freight_load_id, latitude, longitude, accuracy_m, speed_mps, heading_deg)
    values (p_freight_load_id, p_latitude, p_longitude, p_accuracy_m, p_speed_mps, p_heading_deg)
    returning id into v_history_id;
  end if;
  insert into public.freight_load_locations (freight_load_id, latitude, longitude, accuracy_m, speed_mps, heading_deg)
  values (p_freight_load_id, p_latitude, p_longitude, p_accuracy_m, p_speed_mps, p_heading_deg)
  on conflict (freight_load_id) do update
  set latitude = excluded.latitude, longitude = excluded.longitude, accuracy_m = excluded.accuracy_m,
      speed_mps = excluded.speed_mps, heading_deg = excluded.heading_deg, recorded_at = now();
  return v_history_id;
end;
$function$;

create or replace function public.record_freight_load_location_batch(
  p_freight_load_id uuid, p_device_id uuid, p_samples jsonb
) returns integer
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
  if v_actor is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if p_device_id is null or jsonb_typeof(p_samples) is distinct from 'array' then raise exception 'A device identifier and sample array are required' using errcode = '22023'; end if;
  v_count := jsonb_array_length(p_samples);
  if v_count < 1 or v_count > 100 then raise exception 'A location batch must contain between 1 and 100 samples' using errcode = '22023'; end if;
  select fl.* into v_load from public.freight_loads fl
  where fl.id = p_freight_load_id and fl.driver_id = v_actor
    and fl.supplier_handover_confirmed_at is not null and fl.driver_pickup_confirmed_at is not null
    and (fl.status = 'in_transit' or (fl.status = 'delivered' and fl.driver_delivery_confirmed_at is not null));
  if not found then raise exception 'Only the assigned driver can synchronize locations after confirmed handover and pickup' using errcode = '42501'; end if;
  for v_sample in
    select * from jsonb_to_recordset(p_samples) as x(
      client_event_id uuid, device_sequence bigint, captured_at timestamptz,
      latitude double precision, longitude double precision, accuracy_m double precision,
      speed_mps double precision, heading_deg double precision
    ) order by captured_at asc, device_sequence asc
  loop
    if v_sample.client_event_id is null or v_sample.device_sequence is null or v_sample.device_sequence < 1
      or v_sample.captured_at is null or v_sample.captured_at > now() + interval '5 minutes'
      or v_sample.captured_at < now() - interval '30 days'
      or v_sample.captured_at < coalesce(v_load.in_transit_at, v_load.accepted_at, v_load.created_at) - interval '5 minutes'
      or (v_load.delivered_at is not null and v_sample.captured_at > v_load.delivered_at)
      or v_sample.latitude is null or v_sample.latitude not between -90 and 90
      or v_sample.longitude is null or v_sample.longitude not between -180 and 180
      or (v_sample.accuracy_m is not null and v_sample.accuracy_m not between 0 and 100000)
      or (v_sample.speed_mps is not null and v_sample.speed_mps not between 0 and 100)
      or (v_sample.heading_deg is not null and v_sample.heading_deg not between 0 and 359.999999) then
      raise exception 'Invalid or out-of-window location sample' using errcode = '22023';
    end if;
    insert into public.freight_load_location_history (
      freight_load_id, latitude, longitude, accuracy_m, speed_mps, heading_deg,
      client_event_id, device_id, device_sequence, captured_at, received_at
    ) values (
      p_freight_load_id, v_sample.latitude, v_sample.longitude, v_sample.accuracy_m,
      v_sample.speed_mps, v_sample.heading_deg, v_sample.client_event_id,
      p_device_id, v_sample.device_sequence, v_sample.captured_at, now()
    ) on conflict do nothing returning id into v_inserted;
    if v_inserted is not null then
      v_accepted := v_accepted + 1;
      insert into public.freight_load_locations (
        freight_load_id, latitude, longitude, accuracy_m, speed_mps, heading_deg,
        captured_at, received_at, recorded_at
      ) values (
        p_freight_load_id, v_sample.latitude, v_sample.longitude, v_sample.accuracy_m,
        v_sample.speed_mps, v_sample.heading_deg, v_sample.captured_at, now(), now()
      ) on conflict (freight_load_id) do update
      set latitude = excluded.latitude, longitude = excluded.longitude, accuracy_m = excluded.accuracy_m,
          speed_mps = excluded.speed_mps, heading_deg = excluded.heading_deg,
          captured_at = excluded.captured_at, received_at = excluded.received_at, recorded_at = now()
      where excluded.captured_at >= public.freight_load_locations.captured_at;
    end if;
    v_inserted := null;
  end loop;
  return v_accepted;
end;
$function$;
