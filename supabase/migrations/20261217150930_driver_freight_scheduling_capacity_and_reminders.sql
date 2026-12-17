alter table public.freight_loads
 add column if not exists pickup_window_start timestamptz,
 add column if not exists pickup_window_end timestamptz,
 add column if not exists expected_arrival_at timestamptz,
 add column if not exists schedule_buffer_before_minutes integer not null default 60,
 add column if not exists schedule_buffer_after_minutes integer not null default 120,
 add column if not exists schedule_updated_at timestamptz,
 add column if not exists schedule_updated_by uuid;
alter table public.freight_load_proposals add column if not exists pickup_window_start timestamptz,add column if not exists pickup_window_end timestamptz;

update public.freight_loads fl set
 pickup_window_start=coalesce(fl.pickup_window_start,case when fl.pickup_date is not null then (fl.pickup_date+time '08:00') at time zone 'Africa/Luanda' else coalesce(fl.accepted_at,fl.created_at) end),
 pickup_window_end=coalesce(fl.pickup_window_end,coalesce(fl.pickup_window_start,case when fl.pickup_date is not null then (fl.pickup_date+time '08:00') at time zone 'Africa/Luanda' else coalesce(fl.accepted_at,fl.created_at) end)+interval '2 hours'),
 expected_arrival_at=coalesce(fl.expected_arrival_at,coalesce(fl.pickup_window_start,case when fl.pickup_date is not null then (fl.pickup_date+time '08:00') at time zone 'Africa/Luanda' else coalesce(fl.accepted_at,fl.created_at) end)+pg_catalog.make_interval(mins=>coalesce(fl.route_duration_minutes,240)));

CREATE OR REPLACE FUNCTION private.assert_driver_freight_schedule_available(p_driver_id uuid, p_freight_load_id uuid, p_pickup_start timestamp with time zone, p_route_duration_minutes integer, p_buffer_before_minutes integer DEFAULT 60, p_buffer_after_minutes integer DEFAULT 120)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_conflict public.freight_loads%rowtype; v_existing_start timestamptz; v_candidate_end timestamptz;
begin
 if p_driver_id is null or p_pickup_start is null then raise exception 'Motorista e horário de recolha são obrigatórios.' using errcode='22023'; end if;
 if p_route_duration_minutes is null or p_route_duration_minutes<1 or p_route_duration_minutes>10080 then raise exception 'A duração estimada da viagem é inválida.' using errcode='22023'; end if;
 if p_buffer_before_minutes not between 0 and 720 or p_buffer_after_minutes not between 0 and 720 then raise exception 'Intervalos de segurança inválidos.' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_driver_id::text,0));
 v_candidate_end:=greatest(p_pickup_start+pg_catalog.make_interval(mins=>p_route_duration_minutes),p_pickup_start+interval '2 hours')+pg_catalog.make_interval(mins=>p_buffer_after_minutes);
 select fl.* into v_conflict from public.freight_loads fl
 where fl.driver_id=p_driver_id and fl.id is distinct from p_freight_load_id
 and fl.status in ('accepted','at_pickup','in_transit')
 and fl.driver_delivery_confirmed_at is null and fl.buyer_receipt_confirmed_at is null
 and tstzrange(
   coalesce(fl.pickup_window_start,case when fl.pickup_date is not null then (fl.pickup_date+time '08:00') at time zone 'Africa/Luanda' else coalesce(fl.accepted_at,fl.created_at) end)-pg_catalog.make_interval(mins=>p_buffer_before_minutes),
   greatest(
     coalesce(fl.expected_arrival_at,coalesce(fl.pickup_window_start,case when fl.pickup_date is not null then (fl.pickup_date+time '08:00') at time zone 'Africa/Luanda' else coalesce(fl.accepted_at,fl.created_at) end)+pg_catalog.make_interval(mins=>coalesce(fl.route_duration_minutes,240))),
     coalesce(fl.pickup_window_end,coalesce(fl.pickup_window_start,case when fl.pickup_date is not null then (fl.pickup_date+time '08:00') at time zone 'Africa/Luanda' else coalesce(fl.accepted_at,fl.created_at) end)+interval '2 hours'),
     now()+interval '30 minutes'
   )+pg_catalog.make_interval(mins=>p_buffer_after_minutes),'[)'
 ) && tstzrange(p_pickup_start-pg_catalog.make_interval(mins=>p_buffer_before_minutes),v_candidate_end,'[)')
 order by fl.pickup_window_start nulls last,fl.created_at limit 1;
 if found then
  v_existing_start:=coalesce(v_conflict.pickup_window_start,case when v_conflict.pickup_date is not null then (v_conflict.pickup_date+time '08:00') at time zone 'Africa/Luanda' else coalesce(v_conflict.accepted_at,v_conflict.created_at) end);
  raise exception 'Conflito de agenda: já tens a carga "%" entre % e %. Escolhe outro horário compatível.',v_conflict.product_name,
   to_char(v_existing_start at time zone 'Africa/Luanda','DD/MM/YYYY HH24:MI'),
   to_char(greatest(coalesce(v_conflict.expected_arrival_at,v_existing_start+pg_catalog.make_interval(mins=>coalesce(v_conflict.route_duration_minutes,240))),now()+interval '30 minutes') at time zone 'Africa/Luanda','DD/MM/YYYY HH24:MI')
   using errcode='23P01';
 end if;
end; $function$
;

CREATE OR REPLACE FUNCTION private.set_freight_schedule_defaults()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_local_start timestamptz;
begin
  if tg_op = 'INSERT' then
    if new.pickup_window_start is null then
      if new.pickup_date is not null then
        v_local_start := (new.pickup_date + time '08:00') at time zone 'Africa/Luanda';
        if new.pickup_date <= (now() at time zone 'Africa/Luanda')::date then
          v_local_start := greatest(v_local_start, now() + interval '45 minutes');
        end if;
      else
        v_local_start := now() + interval '60 minutes';
      end if;
      new.pickup_window_start := v_local_start;
    end if;
  elsif new.pickup_date is distinct from old.pickup_date
    and new.pickup_window_start is not distinct from old.pickup_window_start then
    if new.pickup_date is not null then
      v_local_start := (new.pickup_date + time '08:00') at time zone 'Africa/Luanda';
      if new.pickup_date <= (now() at time zone 'Africa/Luanda')::date then
        v_local_start := greatest(v_local_start, now() + interval '45 minutes');
      end if;
      new.pickup_window_start := v_local_start;
    end if;
  end if;

  if new.pickup_window_start is null then
    new.pickup_window_start := now() + interval '60 minutes';
  end if;

  if new.pickup_window_end is null
    or (tg_op = 'UPDATE'
      and new.pickup_window_start is distinct from old.pickup_window_start
      and new.pickup_window_end is not distinct from old.pickup_window_end) then
    new.pickup_window_end := new.pickup_window_start + interval '2 hours';
  end if;

  new.expected_arrival_at := new.pickup_window_start
    + pg_catalog.make_interval(mins => coalesce(new.route_duration_minutes, 240));
  return new;
end;
$function$
;

drop trigger if exists trg_set_freight_schedule_defaults on public.freight_loads;
create trigger trg_set_freight_schedule_defaults before insert or update of pickup_date,pickup_window_start,pickup_window_end,route_duration_minutes on public.freight_loads for each row execute function private.set_freight_schedule_defaults();

CREATE OR REPLACE FUNCTION public.get_driver_freight_schedule(p_from timestamp with time zone DEFAULT (now() - '30 days'::interval), p_to timestamp with time zone DEFAULT (now() + '180 days'::interval))
 RETURNS TABLE(id uuid, driver_id uuid, vehicle_id uuid, product_name text, origin_label text, destination_label text, weight_kg numeric, status text, pickup_date date, pickup_window_start timestamp with time zone, pickup_window_end timestamp with time zone, expected_arrival_at timestamp with time zone, route_duration_minutes integer, schedule_buffer_before_minutes integer, schedule_buffer_after_minutes integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid:=auth.uid();
begin
 if v_actor is null or not exists(select 1 from public.users u where u.id=v_actor and u.user_type::text='motorista') then raise exception 'Apenas o motorista autenticado pode consultar a sua agenda.' using errcode='42501'; end if;
 if p_from is null or p_to is null or p_to<=p_from or p_to>p_from+interval '400 days' then raise exception 'Intervalo de agenda inválido.' using errcode='22023'; end if;
 return query select fl.id,fl.driver_id,fl.vehicle_id,fl.product_name,fl.origin_label,fl.destination_label,fl.weight_kg,fl.status,fl.pickup_date,fl.pickup_window_start,fl.pickup_window_end,fl.expected_arrival_at,fl.route_duration_minutes,fl.schedule_buffer_before_minutes,fl.schedule_buffer_after_minutes
 from public.freight_loads fl where fl.driver_id=v_actor and fl.status in ('accepted','at_pickup','in_transit') and fl.driver_delivery_confirmed_at is null
 and fl.pickup_window_start<p_to and coalesce(fl.expected_arrival_at,fl.pickup_window_start+interval '4 hours')>=p_from order by fl.pickup_window_start;
end; $function$
;

revoke all on function public.get_driver_freight_schedule(timestamptz,timestamptz) from public,anon;
grant execute on function public.get_driver_freight_schedule(timestamptz,timestamptz) to authenticated;

CREATE OR REPLACE FUNCTION public.update_driver_freight_schedule(p_freight_load_id uuid, p_pickup_window_start timestamp with time zone, p_pickup_window_end timestamp with time zone)
 RETURNS TABLE(freight_load_id uuid, pickup_window_start timestamp with time zone, pickup_window_end timestamp with time zone, expected_arrival_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid:=auth.uid(); v_load public.freight_loads%rowtype;
begin
 if v_actor is null then raise exception 'Authentication required' using errcode='42501'; end if;
 select * into v_load from public.freight_loads fl where fl.id=p_freight_load_id for update;
 if not found or v_load.driver_id is distinct from v_actor then raise exception 'Só o motorista atribuído pode reagendar esta carga.' using errcode='42501'; end if;
 if v_load.status not in ('accepted') or v_load.driver_pickup_confirmed_at is not null then raise exception 'A carga já iniciou a recolha ou a viagem e não pode ser reagendada.' using errcode='40001'; end if;
 if p_pickup_window_start is null or p_pickup_window_end is null or p_pickup_window_start<now()+interval '15 minutes' or p_pickup_window_start>now()+interval '180 days' or p_pickup_window_end<=p_pickup_window_start or p_pickup_window_end>p_pickup_window_start+interval '4 hours' then raise exception 'Escolhe uma janela futura de recolha com duração máxima de quatro horas.' using errcode='22023'; end if;
 perform private.assert_driver_freight_schedule_available(v_actor,v_load.id,p_pickup_window_start,coalesce(v_load.route_duration_minutes,240),coalesce(v_load.schedule_buffer_before_minutes,60),coalesce(v_load.schedule_buffer_after_minutes,120));
 update public.freight_loads fl set pickup_date=(p_pickup_window_start at time zone 'Africa/Luanda')::date,pickup_window_start=p_pickup_window_start,pickup_window_end=p_pickup_window_end,schedule_updated_at=now(),schedule_updated_by=v_actor,updated_at=now() where fl.id=v_load.id returning fl.* into v_load;
 insert into public.notifications(user_id,type,title,message,metadata)
 select distinct participant.user_id,'freight_schedule_changed','Horário de recolha actualizado',
 format('O motorista actualizou a recolha de %s para %s. Consulta a operação para confirmar o novo horário.',v_load.product_name,to_char(v_load.pickup_window_start at time zone 'Africa/Luanda','DD/MM/YYYY HH24:MI')),
 jsonb_build_object('freight_load_id',v_load.id,'path','/cargas','pickup_window_start',v_load.pickup_window_start)
 from unnest(array[v_load.buyer_id,v_load.supplier_id]) participant(user_id) where participant.user_id is not null;
 return query select v_load.id,v_load.pickup_window_start,v_load.pickup_window_end,v_load.expected_arrival_at;
end; $function$
;

revoke all on function public.update_driver_freight_schedule(uuid,timestamptz,timestamptz) from public,anon;
grant execute on function public.update_driver_freight_schedule(uuid,timestamptz,timestamptz) to authenticated;

create table if not exists private.freight_schedule_reminder_events(
 id bigint generated always as identity primary key,freight_load_id uuid not null references public.freight_loads(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,reminder_kind text not null check(reminder_kind in ('24h','2h','30m')),
 pickup_window_start timestamptz not null,created_at timestamptz not null default now(),
 unique(freight_load_id,user_id,reminder_kind,pickup_window_start));
alter table private.freight_schedule_reminder_events enable row level security;
revoke all on private.freight_schedule_reminder_events from public,anon,authenticated;

CREATE OR REPLACE FUNCTION public.process_freight_schedule_reminders()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_count integer:=0;
begin
 with due as (
  select distinct fl.id freight_load_id,participant.user_id,reminder.kind reminder_kind,fl.pickup_window_start,fl.product_name,fl.origin_label,fl.destination_label
  from public.freight_loads fl cross join lateral(values('24h'::text,interval '24 hours'),('2h'::text,interval '2 hours'),('30m'::text,interval '30 minutes')) reminder(kind,lead_time)
  cross join lateral unnest(array[fl.driver_id,fl.buyer_id,fl.supplier_id]) participant(user_id)
  where participant.user_id is not null and fl.driver_id is not null and fl.status='accepted' and fl.driver_delivery_confirmed_at is null
   and fl.pickup_window_start>now() and fl.pickup_window_start<=now()+reminder.lead_time and fl.pickup_window_start>now()+reminder.lead_time-interval '5 minutes'
 ), inserted as (
  insert into private.freight_schedule_reminder_events(freight_load_id,user_id,reminder_kind,pickup_window_start)
  select freight_load_id,user_id,reminder_kind,pickup_window_start from due on conflict do nothing
  returning freight_load_id,user_id,reminder_kind,pickup_window_start
 )
 insert into public.notifications(user_id,type,title,message,metadata)
 select inserted.user_id,'freight_schedule_reminder',
  case inserted.reminder_kind when '24h' then 'Recolha amanhã' when '2h' then 'Recolha dentro de duas horas' else 'Recolha dentro de 30 minutos' end,
  format('A carga %s (%s → %s) tem recolha prevista para %s. Consulta a tua agenda AgriLink.',due.product_name,due.origin_label,due.destination_label,to_char(inserted.pickup_window_start at time zone 'Africa/Luanda','DD/MM/YYYY HH24:MI')),
  jsonb_build_object('freight_load_id',inserted.freight_load_id,'reminder_kind',inserted.reminder_kind,'pickup_window_start',inserted.pickup_window_start,'path','/cargas')
 from inserted join due on due.freight_load_id=inserted.freight_load_id and due.user_id=inserted.user_id and due.reminder_kind=inserted.reminder_kind and due.pickup_window_start=inserted.pickup_window_start;
 get diagnostics v_count=row_count; return v_count;
end; $function$
;

revoke all on function public.process_freight_schedule_reminders() from public,anon,authenticated;

CREATE OR REPLACE FUNCTION public.submit_freight_quote(p_freight_load_id uuid, p_price_method text, p_manual_price numeric, p_route_distance_km numeric, p_route_duration_minutes integer, p_resolved_origin_lat double precision, p_resolved_origin_lng double precision, p_resolved_destination_lat double precision, p_resolved_destination_lng double precision, p_vehicle_id uuid, p_snapped_origin_lat double precision, p_snapped_origin_lng double precision, p_snapped_destination_lat double precision, p_snapped_destination_lng double precision, p_driver_commitment_confirmed boolean)
 RETURNS TABLE(id uuid, freight_load_id uuid, driver_id uuid, driver_offered_price numeric, status text, revision integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_actor_id uuid := auth.uid();
  v_user_type text;
  v_email_verified boolean;
  v_vehicle public.driver_vehicles%ROWTYPE;
  v_license public.driver_licenses%ROWTYPE;
  v_load public.freight_loads%ROWTYPE;
  v_order public.pre_orders%ROWTYPE;
  v_base_fare numeric;
  v_rate_per_km numeric;
  v_rate_per_100kg numeric;
  v_category_multipliers jsonb;
  v_product_category text;
  v_category_multiplier numeric;
  v_price numeric;
  v_minimum_distance_km double precision;
  v_origin_snap_distance_km double precision;
  v_destination_snap_distance_km double precision;
  v_snap_haversine double precision;
  v_latitude_delta double precision;
  v_longitude_delta double precision;
  v_haversine double precision;
  v_proposal public.freight_load_proposals%ROWTYPE;
  v_driver_name text;
  v_vehicle_name text;
  v_changed boolean := false;
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_driver_commitment_confirmed IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Confirma a tua disponibilidade e os compromissos de entrega antes de propor o frete'
      USING ERRCODE = '42501';
  END IF;

  SELECT u.user_type::text, u.email_verified, u.full_name
    INTO v_user_type, v_email_verified, v_driver_name
  FROM public.users AS u
  WHERE u.id = v_actor_id
  FOR SHARE;

  IF v_user_type IS DISTINCT FROM 'motorista' OR v_email_verified IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Apenas um motorista com e-mail verificado pode propor um transporte'
      USING ERRCODE = '42501';
  END IF;

  SELECT dl.* INTO v_license
  FROM public.driver_licenses AS dl
  WHERE dl.driver_id = v_actor_id
  FOR SHARE;

  IF NOT FOUND
    OR v_license.verification_status IS DISTINCT FROM 'approved'
    OR v_license.issued_at > current_date
    OR v_license.expires_at < current_date THEN
    RAISE EXCEPTION 'A carta de condução deve estar aprovada e válida'
      USING ERRCODE = '42501';
  END IF;

  SELECT dv.* INTO v_vehicle
  FROM public.driver_vehicles AS dv
  WHERE dv.id = p_vehicle_id
    AND dv.driver_id = v_actor_id
    AND dv.is_active IS TRUE
    AND dv.verification_status = 'approved'
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Selecciona um veículo activo e aprovado pela administração'
      USING ERRCODE = '42501';
  END IF;

  IF v_vehicle.capacity_kg < 1
    OR NOT v_vehicle.brakes_ok
    OR NOT v_vehicle.tires_ok
    OR NOT v_vehicle.lights_ok
    OR v_vehicle.body_condition = 'needs_attention' THEN
    RAISE EXCEPTION 'O veículo não cumpre os requisitos mínimos de capacidade e segurança'
      USING ERRCODE = '22023';
  END IF;

  IF v_vehicle.maintenance_valid_until IS NULL
    OR v_vehicle.maintenance_valid_until < current_date
    OR v_vehicle.inspection_valid_until IS NULL
    OR v_vehicle.inspection_valid_until < current_date
    OR v_vehicle.insurance_valid_until IS NULL
    OR v_vehicle.insurance_valid_until < current_date THEN
    RAISE EXCEPTION 'A manutenção, inspecção e seguro do veículo têm de estar válidos'
      USING ERRCODE = '22023';
  END IF;

  SELECT fl.* INTO v_load
  FROM public.freight_loads AS fl
  WHERE fl.id = p_freight_load_id
  FOR UPDATE;

  IF NOT FOUND OR v_load.pre_order_id IS NULL THEN
    RAISE EXCEPTION 'Carga de pré-compra não encontrada' USING ERRCODE = 'P0002';
  END IF;
  IF v_load.status NOT IN ('available', 'open', 'agendado')
    OR v_load.driver_id IS NOT NULL
    OR v_load.created_by = v_actor_id
    OR v_load.buyer_id = v_actor_id
    OR v_load.supplier_id = v_actor_id THEN
    RAISE EXCEPTION 'Esta carga já não está disponível para propostas'
      USING ERRCODE = '40001';
  END IF;
  IF v_load.weight_kg <= 0 OR v_load.weight_kg > v_vehicle.capacity_kg THEN
    RAISE EXCEPTION 'A capacidade do veículo é insuficiente para esta carga'
      USING ERRCODE = '22023';
  END IF;

  SELECT po.* INTO v_order
  FROM public.pre_orders AS po
  WHERE po.id = v_load.pre_order_id
  FOR SHARE;
  IF NOT FOUND OR v_order.status IS DISTINCT FROM 'accepted'
    OR coalesce(v_order.payment_status, 'unpaid') <> 'unpaid' THEN
    RAISE EXCEPTION 'A pré-compra não está disponível para negociação de transporte'
      USING ERRCODE = '40001';
  END IF;
  IF v_load.buyer_id IS NULL OR v_load.supplier_id IS NULL THEN
    RAISE EXCEPTION 'Os participantes da pré-compra não estão definidos'
      USING ERRCODE = 'P0002';
  END IF;

  IF p_route_distance_km IS NULL OR p_route_distance_km <= 0 OR p_route_distance_km > 100000
    OR p_route_duration_minutes IS NULL OR p_route_duration_minutes <= 0 THEN
    RAISE EXCEPTION 'É necessário calcular uma rota rodoviária válida antes de propor um preço'
      USING ERRCODE = '22023';
  END IF;
  IF (v_load.origin_lat IS NULL) <> (v_load.origin_lng IS NULL)
    OR (v_load.destination_lat IS NULL) <> (v_load.destination_lng IS NULL) THEN
    RAISE EXCEPTION 'A carga contém coordenadas GPS incompletas; corrige a origem ou o destino antes de propor o frete'
      USING ERRCODE = '22023';
  END IF;

  IF p_resolved_origin_lat IS NULL OR p_resolved_origin_lng IS NULL
    OR p_resolved_destination_lat IS NULL OR p_resolved_destination_lng IS NULL
    OR p_resolved_origin_lat NOT BETWEEN -18.5 AND -4.2
    OR p_resolved_destination_lat NOT BETWEEN -18.5 AND -4.2
    OR p_resolved_origin_lng NOT BETWEEN 11.4 AND 24.2
    OR p_resolved_destination_lng NOT BETWEEN 11.4 AND 24.2
    OR p_snapped_origin_lat IS NULL OR p_snapped_origin_lng IS NULL
    OR p_snapped_destination_lat IS NULL OR p_snapped_destination_lng IS NULL
    OR p_snapped_origin_lat NOT BETWEEN -18.5 AND -4.2
    OR p_snapped_destination_lat NOT BETWEEN -18.5 AND -4.2
    OR p_snapped_origin_lng NOT BETWEEN 11.4 AND 24.2
    OR p_snapped_destination_lng NOT BETWEEN 11.4 AND 24.2 THEN
    RAISE EXCEPTION 'O serviço de rotas devolveu coordenadas GPS inválidas'
      USING ERRCODE = '22023';
  END IF;

  -- If the order already has precise GPS coordinates, a driver cannot move
  -- either endpoint while quoting. Geocoding is only used when the order lacks
  -- coordinates; the resolved points are stored on the proposal, not shared.
  IF v_load.origin_lat IS NOT NULL AND v_load.origin_lng IS NOT NULL THEN
    v_latitude_delta := radians(p_resolved_origin_lat - v_load.origin_lat);
    v_longitude_delta := radians(p_resolved_origin_lng - v_load.origin_lng);
    v_snap_haversine := power(sin(v_latitude_delta / 2), 2)
      + cos(radians(v_load.origin_lat)) * cos(radians(p_resolved_origin_lat))
      * power(sin(v_longitude_delta / 2), 2);
    IF 2 * 6371 * asin(least(1, sqrt(v_snap_haversine))) > 0.5 THEN
      RAISE EXCEPTION 'A origem proposta diverge da localização registada na encomenda'
        USING ERRCODE = '22023';
    END IF;
  END IF;
  IF v_load.destination_lat IS NOT NULL AND v_load.destination_lng IS NOT NULL THEN
    v_latitude_delta := radians(p_resolved_destination_lat - v_load.destination_lat);
    v_longitude_delta := radians(p_resolved_destination_lng - v_load.destination_lng);
    v_snap_haversine := power(sin(v_latitude_delta / 2), 2)
      + cos(radians(v_load.destination_lat)) * cos(radians(p_resolved_destination_lat))
      * power(sin(v_longitude_delta / 2), 2);
    IF 2 * 6371 * asin(least(1, sqrt(v_snap_haversine))) > 0.5 THEN
      RAISE EXCEPTION 'O destino proposto diverge da localização registada na encomenda'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  v_latitude_delta := radians(p_snapped_origin_lat - p_resolved_origin_lat);
  v_longitude_delta := radians(p_snapped_origin_lng - p_resolved_origin_lng);
  v_snap_haversine := power(sin(v_latitude_delta / 2), 2)
    + cos(radians(p_resolved_origin_lat)) * cos(radians(p_snapped_origin_lat))
    * power(sin(v_longitude_delta / 2), 2);
  v_origin_snap_distance_km := 2 * 6371 * asin(least(1, sqrt(v_snap_haversine)));

  v_latitude_delta := radians(p_snapped_destination_lat - p_resolved_destination_lat);
  v_longitude_delta := radians(p_snapped_destination_lng - p_resolved_destination_lng);
  v_snap_haversine := power(sin(v_latitude_delta / 2), 2)
    + cos(radians(p_resolved_destination_lat)) * cos(radians(p_snapped_destination_lat))
    * power(sin(v_longitude_delta / 2), 2);
  v_destination_snap_distance_km := 2 * 6371 * asin(least(1, sqrt(v_snap_haversine)));

  IF v_origin_snap_distance_km > 25 OR v_destination_snap_distance_km > 25 THEN
    RAISE EXCEPTION 'A estrada está demasiado distante de um dos pontos GPS'
      USING ERRCODE = '22023';
  END IF;

  v_latitude_delta := radians(p_snapped_destination_lat - p_snapped_origin_lat);
  v_longitude_delta := radians(p_snapped_destination_lng - p_snapped_origin_lng);
  v_haversine := power(sin(v_latitude_delta / 2), 2)
    + cos(radians(p_snapped_origin_lat)) * cos(radians(p_snapped_destination_lat))
    * power(sin(v_longitude_delta / 2), 2);
  v_minimum_distance_km := 2 * 6371 * asin(least(1, sqrt(v_haversine)));

  IF p_route_distance_km < v_minimum_distance_km * 0.95
    OR p_route_distance_km > greatest(v_minimum_distance_km * 10, v_minimum_distance_km + 50) THEN
    RAISE EXCEPTION 'A distância rodoviária calculada é inconsistente com os pontos GPS'
      USING ERRCODE = '22023';
  END IF;

  IF p_price_method = 'manual' THEN
    IF p_manual_price IS NULL OR p_manual_price < 0.01 OR p_manual_price > 1000000000000
      OR p_manual_price::text IN ('NaN', 'Infinity', '-Infinity') THEN
      RAISE EXCEPTION 'Introduz um preço de transporte válido'
        USING ERRCODE = '22023';
    END IF;
    v_price := round(p_manual_price, 2);
  ELSIF p_price_method = 'suggested' THEN
    SELECT settings.base_fare_kz, settings.rate_per_km_kz,
      settings.rate_per_100kg_kz, settings.category_multipliers
    INTO v_base_fare, v_rate_per_km, v_rate_per_100kg, v_category_multipliers
    FROM public.freight_pricing_settings AS settings
    WHERE settings.id = true;

    IF v_base_fare IS NULL OR v_rate_per_km IS NULL OR v_rate_per_100kg IS NULL THEN
      RAISE EXCEPTION 'A configuração de preços de transporte da AgriLink está incompleta'
        USING ERRCODE = '22023';
    END IF;

    SELECT lower(btrim(product.category)) INTO v_product_category
    FROM public.products AS product
    WHERE product.id = v_load.product_id;

    v_category_multiplier := coalesce(
      (v_category_multipliers ->> coalesce(v_product_category, ''))::numeric, 1
    );
    v_price := round((
      v_base_fare + (p_route_distance_km * v_rate_per_km)
      + ((v_load.weight_kg / 100) * v_rate_per_100kg)
    ) * v_category_multiplier, 2);

    IF v_price <= 0 OR v_price > 1000000000000 THEN
      RAISE EXCEPTION 'O preço sugerido de transporte é inválido'
        USING ERRCODE = '22023';
    END IF;
  ELSE
    RAISE EXCEPTION 'Selecciona preço manual ou sugerido'
      USING ERRCODE = '22023';
  END IF;

  v_vehicle_name := concat_ws(' ', v_vehicle.vehicle_type, v_vehicle.make, v_vehicle.model);

  IF EXISTS (
    SELECT 1 FROM public.freight_load_proposals AS selected_proposal
    WHERE selected_proposal.freight_load_id = v_load.id
      AND selected_proposal.driver_id = v_actor_id
      AND selected_proposal.status = 'selected'
  ) THEN
    RAISE EXCEPTION 'A tua proposta já foi seleccionada. Aguarda a decisão do fornecedor.'
      USING ERRCODE = '40001';
  END IF;

  SELECT proposal.* INTO v_proposal
  FROM public.freight_load_proposals AS proposal
  WHERE proposal.freight_load_id = v_load.id
    AND proposal.driver_id = v_actor_id
    AND proposal.status = 'pending'
  FOR UPDATE;

  IF FOUND THEN
    IF ROW(
      v_proposal.vehicle_id, v_proposal.price, v_proposal.price_method,
      v_proposal.route_distance_km, v_proposal.route_duration_minutes,
      v_proposal.resolved_origin_lat, v_proposal.resolved_origin_lng,
      v_proposal.resolved_destination_lat, v_proposal.resolved_destination_lng,
      v_proposal.snapped_origin_lat, v_proposal.snapped_origin_lng,
      v_proposal.snapped_destination_lat, v_proposal.snapped_destination_lng
    ) IS DISTINCT FROM ROW(
      v_vehicle.id, v_price, p_price_method, p_route_distance_km,
      p_route_duration_minutes, p_resolved_origin_lat, p_resolved_origin_lng,
      p_resolved_destination_lat, p_resolved_destination_lng,
      p_snapped_origin_lat, p_snapped_origin_lng,
      p_snapped_destination_lat, p_snapped_destination_lng
    ) THEN
      UPDATE public.freight_load_proposals AS proposal
      SET vehicle_id = v_vehicle.id,
        vehicle_display_name = v_vehicle_name,
        price = v_price,
        price_method = p_price_method,
        route_distance_km = p_route_distance_km,
        route_duration_minutes = p_route_duration_minutes,
        resolved_origin_lat = p_resolved_origin_lat,
        resolved_origin_lng = p_resolved_origin_lng,
        resolved_destination_lat = p_resolved_destination_lat,
        resolved_destination_lng = p_resolved_destination_lng,
        snapped_origin_lat = p_snapped_origin_lat,
        snapped_origin_lng = p_snapped_origin_lng,
        snapped_destination_lat = p_snapped_destination_lat,
        snapped_destination_lng = p_snapped_destination_lng,
        driver_commitment_confirmed_at = now(),
        revision = proposal.revision + 1,
        updated_at = now()
      WHERE proposal.id = v_proposal.id
      RETURNING proposal.* INTO v_proposal;

      v_changed := true;
      INSERT INTO public.freight_load_proposal_events (
        proposal_id, freight_load_id, actor_id, event_type, revision, metadata
      ) VALUES (
        v_proposal.id, v_load.id, v_actor_id, 'revised', v_proposal.revision,
        jsonb_build_object('price', v_price, 'vehicle_id', v_vehicle.id)
      );
    END IF;
  ELSE
    INSERT INTO public.freight_load_proposals (
      freight_load_id, pre_order_id, buyer_id, supplier_id, driver_id, vehicle_id,
      driver_display_name, vehicle_display_name, product_name, weight_kg,
      origin_label, destination_label, currency, price, price_method,
      route_distance_km, route_duration_minutes,
      resolved_origin_lat, resolved_origin_lng, resolved_destination_lat, resolved_destination_lng,
      snapped_origin_lat, snapped_origin_lng,
      snapped_destination_lat, snapped_destination_lng,
      driver_commitment_confirmed_at
    ) VALUES (
      v_load.id, v_load.pre_order_id, v_load.buyer_id, v_load.supplier_id,
      v_actor_id, v_vehicle.id, coalesce(nullif(btrim(v_driver_name), ''), 'Motorista'),
      v_vehicle_name, v_load.product_name, v_load.weight_kg,
      v_load.origin_label, v_load.destination_label, coalesce(v_load.currency, 'Kz'),
      v_price, p_price_method, p_route_distance_km, p_route_duration_minutes,
      p_resolved_origin_lat, p_resolved_origin_lng, p_resolved_destination_lat, p_resolved_destination_lng,
      p_snapped_origin_lat, p_snapped_origin_lng,
      p_snapped_destination_lat, p_snapped_destination_lng, now()
    )
    RETURNING * INTO v_proposal;
    v_changed := true;

    INSERT INTO public.freight_load_proposal_events (
      proposal_id, freight_load_id, actor_id, event_type, revision, metadata
    ) VALUES (
      v_proposal.id, v_load.id, v_actor_id, 'submitted', v_proposal.revision,
      jsonb_build_object('price', v_price, 'vehicle_id', v_vehicle.id)
    );
  END IF;

  IF v_changed THEN
    INSERT INTO public.notifications (user_id, type, title, message, metadata)
    VALUES (
      v_load.buyer_id, 'freight_quote',
      'Nova proposta de transporte recebida',
      format('Um motorista apresentou uma proposta de %s %s para transportar %s kg. Compara as propostas e selecciona a melhor opção.',
        to_char(v_proposal.price, 'FM999G999G999G990D00'), coalesce(v_load.currency, 'Kz'),
        to_char(v_load.weight_kg, 'FM999G999G999G990D00')),
      jsonb_build_object('pre_order_id', v_load.pre_order_id, 'freight_load_id', v_load.id,
        'freight_proposal_id', v_proposal.id, 'path', '/perfil?tab=orders')
    );
  END IF;

  RETURN QUERY SELECT v_proposal.id, v_proposal.freight_load_id,
    v_proposal.driver_id, v_proposal.price, v_proposal.status, v_proposal.revision;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.respond_to_freight_proposal(p_proposal_id uuid, p_approved boolean)
 RETURNS TABLE(id uuid, freight_load_id uuid, driver_id uuid, status text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_actor_id uuid := auth.uid();
  v_proposal public.freight_load_proposals%ROWTYPE;
  v_load public.freight_loads%ROWTYPE;
  v_order public.pre_orders%ROWTYPE;
BEGIN
  IF v_actor_id IS NULL OR p_proposal_id IS NULL OR p_approved IS NULL THEN
    RAISE EXCEPTION 'Invalid freight proposal response' USING ERRCODE = '42501';
  END IF;

  SELECT fl.* INTO v_load
  FROM public.freight_loads AS fl
  JOIN public.freight_load_proposals AS proposal
    ON proposal.freight_load_id = fl.id
  WHERE proposal.id = p_proposal_id
  FOR UPDATE OF fl;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Freight proposal not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_actor_id IS DISTINCT FROM v_load.supplier_id THEN
    RAISE EXCEPTION 'Only the supplier may approve the selected freight proposal'
      USING ERRCODE = '42501';
  END IF;

  SELECT po.* INTO v_order
  FROM public.pre_orders AS po
  WHERE po.id = v_load.pre_order_id
  FOR SHARE;
  IF NOT FOUND OR v_order.status IS DISTINCT FROM 'accepted'
    OR coalesce(v_order.payment_status, 'unpaid') <> 'unpaid' THEN
    RAISE EXCEPTION 'The order is no longer eligible for freight assignment'
      USING ERRCODE = '40001';
  END IF;

  SELECT proposal.* INTO v_proposal
  FROM public.freight_load_proposals AS proposal
  WHERE proposal.id = p_proposal_id
    AND proposal.freight_load_id = v_load.id
  FOR UPDATE;
  IF NOT FOUND OR v_proposal.status IS DISTINCT FROM 'selected' THEN
    RAISE EXCEPTION 'Only the buyer-selected proposal can be approved'
      USING ERRCODE = '40001';
  END IF;

  IF NOT p_approved THEN
    UPDATE public.freight_load_proposals AS proposal
    SET status = 'rejected', supplier_responded_at = now(), updated_at = now()
    WHERE proposal.id = v_proposal.id
    RETURNING proposal.* INTO v_proposal;

    INSERT INTO public.freight_load_proposal_events (
      proposal_id, freight_load_id, actor_id, event_type, revision, metadata
    ) VALUES (
      v_proposal.id, v_load.id, v_actor_id, 'supplier_rejected', v_proposal.revision, '{}'::jsonb
    );

    INSERT INTO public.notifications (user_id, type, title, message, metadata)
    VALUES
      (v_proposal.buyer_id, 'freight_quote_update',
        'O fornecedor recusou a proposta seleccionada',
        'O fornecedor recusou esta atribuição. Podes seleccionar outra proposta disponível.',
        jsonb_build_object('pre_order_id', v_proposal.pre_order_id,
          'freight_load_id', v_load.id, 'freight_proposal_id', v_proposal.id,
          'path', '/perfil?tab=orders')),
      (v_proposal.driver_id, 'freight_quote_update',
        'A proposta não foi aprovada pelo fornecedor',
        'O fornecedor recusou a atribuição. A carga voltou a ficar disponível para selecção de outra proposta.',
        jsonb_build_object('pre_order_id', v_proposal.pre_order_id,
          'freight_load_id', v_load.id, 'freight_proposal_id', v_proposal.id,
          'path', '/cargas'));

    RETURN QUERY SELECT v_proposal.id, v_load.id, v_proposal.driver_id, v_proposal.status;
    RETURN;
  END IF;

  IF v_load.status NOT IN ('available', 'open', 'agendado') OR v_load.driver_id IS NOT NULL THEN
    RAISE EXCEPTION 'The freight load has already been assigned' USING ERRCODE = '40001';
  END IF;

  PERFORM private.assert_driver_freight_schedule_available(v_proposal.driver_id,v_load.id,v_proposal.pickup_window_start,coalesce(v_proposal.route_duration_minutes,240),60,120);

  UPDATE public.freight_load_proposals AS proposal
  SET status = 'approved', supplier_responded_at = now(), updated_at = now()
  WHERE proposal.id = v_proposal.id
  RETURNING proposal.* INTO v_proposal;

  -- This is the first point at which the driver and vehicle are assigned.
  -- The existing database trigger independently revalidates the approved
  -- licence, approved vehicle, safety, capacity and current documents.
  UPDATE public.freight_loads AS fl
  SET driver_id = v_proposal.driver_id,
    vehicle_id = v_proposal.vehicle_id,
    status = 'accepted',
    accepted_at = now(),
    driver_offered_price = v_proposal.price,
    driver_price_method = v_proposal.price_method,
    driver_quote_status = 'approved',
    buyer_quote_approved = true,
    supplier_quote_approved = true,
    route_distance_km = v_proposal.route_distance_km,
    route_duration_minutes = v_proposal.route_duration_minutes,
    pickup_date = (v_proposal.pickup_window_start at time zone 'Africa/Luanda')::date,
    pickup_window_start = v_proposal.pickup_window_start,
    pickup_window_end = v_proposal.pickup_window_end,
    origin_lat = coalesce(fl.origin_lat, v_proposal.resolved_origin_lat),
    origin_lng = coalesce(fl.origin_lng, v_proposal.resolved_origin_lng),
    destination_lat = coalesce(fl.destination_lat, v_proposal.resolved_destination_lat),
    destination_lng = coalesce(fl.destination_lng, v_proposal.resolved_destination_lng),
    driver_commitment_confirmed_at = v_proposal.driver_commitment_confirmed_at,
    updated_at = now()
  WHERE fl.id = v_load.id
  RETURNING fl.* INTO v_load;

  INSERT INTO public.freight_load_proposal_events (
    proposal_id, freight_load_id, actor_id, event_type, revision, metadata
  ) VALUES
    (v_proposal.id, v_load.id, v_actor_id, 'supplier_approved', v_proposal.revision,
      jsonb_build_object('price', v_proposal.price)),
    (v_proposal.id, v_load.id, v_actor_id, 'assigned', v_proposal.revision,
      jsonb_build_object('driver_id', v_proposal.driver_id, 'vehicle_id', v_proposal.vehicle_id));

  -- Once a driver is assigned, all competing proposals are closed and kept in
  -- the audit history; they must not remain selectable in the buyer's UI.
  WITH closed_proposals AS (
    UPDATE public.freight_load_proposals AS proposal
    SET status = 'superseded', updated_at = now()
    WHERE proposal.freight_load_id = v_load.id
      AND proposal.id <> v_proposal.id
      AND proposal.status IN ('pending', 'selected')
    RETURNING proposal.id, proposal.freight_load_id, proposal.revision
  )
  INSERT INTO public.freight_load_proposal_events (
    proposal_id, freight_load_id, actor_id, event_type, revision, metadata
  )
  SELECT closed_proposals.id, closed_proposals.freight_load_id, v_actor_id,
    'superseded', closed_proposals.revision,
    jsonb_build_object('reason', 'another_driver_was_assigned')
  FROM closed_proposals;

  INSERT INTO public.notifications (user_id, type, title, message, metadata)
  VALUES
    (v_proposal.buyer_id, 'freight_quote_approved',
      'Acordo de transporte fechado',
      'O comprador seleccionou e o fornecedor aprovou a proposta. O motorista e o veículo foram atribuídos. A confirmação financeira continua a ser independente.',
      jsonb_build_object('pre_order_id', v_proposal.pre_order_id,
        'freight_load_id', v_load.id, 'freight_proposal_id', v_proposal.id,
        'path', '/pagamento/' || v_proposal.pre_order_id::text)),
    (v_proposal.driver_id, 'freight_quote_approved',
      'Proposta aprovada e carga atribuída',
      'O fornecedor aprovou a proposta. A carga foi atribuída ao teu veículo. Aguarda as condições de pagamento antes de iniciar a viagem.',
      jsonb_build_object('pre_order_id', v_proposal.pre_order_id,
        'freight_load_id', v_load.id, 'freight_proposal_id', v_proposal.id,
        'path', '/cargas'));

  RETURN QUERY SELECT v_proposal.id, v_load.id, v_proposal.driver_id, v_proposal.status;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.accept_freight_load(p_freight_load_id uuid, p_vehicle_id uuid, p_driver_commitment_confirmed boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  actor_id uuid := auth.uid();
  accepted_id uuid;
  v_vehicle public.driver_vehicles%ROWTYPE;
  v_license public.driver_licenses%ROWTYPE;
  v_load public.freight_loads%ROWTYPE;
  registered_user_type text;
BEGIN
  IF actor_id IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  IF p_driver_commitment_confirmed IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Confirm your availability and delivery commitments before accepting this freight load'
      USING ERRCODE = '42501';
  END IF;

  SELECT u.user_type::text
    INTO registered_user_type
  FROM public.users AS u WHERE u.id = actor_id FOR SHARE;

  IF NOT FOUND OR registered_user_type <> 'motorista' THEN
    RAISE EXCEPTION 'Only a registered driver can accept freight loads' USING ERRCODE = '42501';
  END IF;

  SELECT dl.* INTO v_license
  FROM public.driver_licenses AS dl
  WHERE dl.driver_id = actor_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Complete your driving licence details in your personal profile before accepting freight'
      USING ERRCODE = '42501';
  END IF;
  IF v_license.verification_status = 'rejected'
    OR v_license.issued_at > current_date
    OR v_license.expires_at < current_date THEN
    RAISE EXCEPTION 'Your driving licence is rejected, not yet valid or expired'
      USING ERRCODE = '42501';
  END IF;

  SELECT dv.* INTO v_vehicle
  FROM public.driver_vehicles AS dv
  WHERE dv.id = p_vehicle_id AND dv.driver_id = actor_id AND dv.is_active = true
    AND dv.verification_status = 'approved'
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Register and select an active vehicle before accepting freight' USING ERRCODE = '42501';
  END IF;

  IF v_vehicle.capacity_kg <= 0 THEN
    RAISE EXCEPTION 'A valid vehicle capacity is required' USING ERRCODE = '22023';
  END IF;
  IF NOT v_vehicle.brakes_ok OR NOT v_vehicle.tires_ok OR NOT v_vehicle.lights_ok
    OR v_vehicle.body_condition = 'needs_attention' THEN
    RAISE EXCEPTION 'The selected vehicle does not meet minimum safety requirements' USING ERRCODE = '22023';
  END IF;

  IF v_vehicle.maintenance_valid_until IS NULL OR v_vehicle.maintenance_valid_until < current_date THEN
    RAISE EXCEPTION 'A manutenção preventiva do veículo está em falta ou fora da validade. Actualize o registo antes de aceitar cargas.' USING ERRCODE = '22023';
  END IF;
  IF v_vehicle.inspection_valid_until IS NULL OR v_vehicle.inspection_valid_until < current_date
    OR v_vehicle.insurance_valid_until IS NULL OR v_vehicle.insurance_valid_until < current_date THEN
    RAISE EXCEPTION 'A inspecção e o seguro do veículo devem estar válidos antes de aceitar cargas.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_load FROM public.freight_loads fl WHERE fl.id=p_freight_load_id FOR UPDATE;
  IF NOT FOUND OR v_load.status NOT IN ('available','open','agendado') OR v_load.driver_id IS NOT NULL THEN RAISE EXCEPTION 'Freight load is no longer available' USING ERRCODE='40001'; END IF;
  PERFORM private.assert_driver_freight_schedule_available(actor_id,v_load.id,coalesce(v_load.pickup_window_start,now()+interval '60 minutes'),coalesce(v_load.route_duration_minutes,240),coalesce(v_load.schedule_buffer_before_minutes,60),coalesce(v_load.schedule_buffer_after_minutes,120));

  UPDATE public.freight_loads
  SET driver_id = actor_id, vehicle_id = v_vehicle.id, status = 'accepted',
    accepted_at = now(), driver_commitment_confirmed_at = now()
  WHERE id = p_freight_load_id AND status IN ('available', 'open', 'agendado') AND driver_id IS NULL
    AND weight_kg > 0 AND weight_kg <= v_vehicle.capacity_kg
  RETURNING id INTO accepted_id;

  IF accepted_id IS NULL THEN
    RAISE EXCEPTION 'Freight load is no longer available or exceeds selected vehicle capacity' USING ERRCODE = '40001';
  END IF;

  INSERT INTO public.freight_load_events (freight_load_id, actor_id, event_type)
  VALUES (accepted_id, actor_id, 'accepted');

  RETURN accepted_id;
END;
$function$
;


revoke all on function private.assert_driver_freight_schedule_available(uuid,uuid,timestamptz,integer,integer,integer) from public,anon,authenticated;
revoke all on function public.submit_freight_quote(uuid,text,numeric,numeric,integer,double precision,double precision,double precision,double precision,uuid,double precision,double precision,double precision,double precision,boolean) from public,anon,authenticated;
revoke all on function public.submit_freight_quote(uuid,text,numeric,numeric,integer,double precision,double precision,double precision,double precision,uuid,double precision,double precision,double precision,double precision,timestamptz,timestamptz,boolean) from public,anon;
grant execute on function public.submit_freight_quote(uuid,text,numeric,numeric,integer,double precision,double precision,double precision,double precision,uuid,double precision,double precision,double precision,double precision,timestamptz,timestamptz,boolean) to authenticated;

do $$ declare v_job_id bigint; begin
 for v_job_id in select jobid from cron.job where jobname='agrilink-freight-schedule-reminders' loop perform cron.unschedule(v_job_id); end loop;
 perform cron.schedule('agrilink-freight-schedule-reminders','*/5 * * * *','select public.process_freight_schedule_reminders();');
end; $$;
