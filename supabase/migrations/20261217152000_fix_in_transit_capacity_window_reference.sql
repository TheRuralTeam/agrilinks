CREATE OR REPLACE FUNCTION private.assert_driver_freight_schedule_available(p_driver_id uuid, p_freight_load_id uuid, p_pickup_start timestamp with time zone, p_pickup_end timestamp with time zone, p_route_duration_minutes integer, p_buffer_before_minutes integer DEFAULT 60, p_buffer_after_minutes integer DEFAULT 120)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_conflict public.freight_loads%rowtype; v_existing_start timestamptz; v_candidate_end timestamptz;
begin
 if p_driver_id is null or p_pickup_start is null or p_pickup_end is null then raise exception 'Motorista e janela de recolha são obrigatórios.' using errcode='22023'; end if;
 if p_pickup_start<now()+interval '15 minutes' then raise exception 'A janela de recolha já começou ou está demasiado próxima. Escolhe um horário com pelo menos 15 minutos de antecedência.' using errcode='22023'; end if;
 if p_pickup_start>now()+interval '180 days' or p_pickup_end<=p_pickup_start or p_pickup_end>p_pickup_start+interval '4 hours' then raise exception 'A janela de recolha deve estar nos próximos 180 dias e ter no máximo quatro horas.' using errcode='22023'; end if;
 if p_route_duration_minutes is null or p_route_duration_minutes<1 or p_route_duration_minutes>10080 then raise exception 'A duração estimada da viagem é inválida.' using errcode='22023'; end if;
 if p_buffer_before_minutes not between 0 and 720 or p_buffer_after_minutes not between 0 and 720 then raise exception 'Intervalos de segurança inválidos.' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_driver_id::text,0));
 v_candidate_end:=greatest(p_pickup_start+pg_catalog.make_interval(mins=>p_route_duration_minutes),p_pickup_end)+pg_catalog.make_interval(mins=>p_buffer_after_minutes);
 select fl.* into v_conflict from public.freight_loads fl
 where fl.driver_id=p_driver_id and fl.id is distinct from p_freight_load_id and fl.status in ('accepted','at_pickup','in_transit')
 and fl.driver_delivery_confirmed_at is null and fl.buyer_receipt_confirmed_at is null
 and tstzrange(
  case when fl.status='in_transit' then least(coalesce(fl.pickup_window_start,case when fl.pickup_date is not null then (fl.pickup_date+time '08:00') at time zone 'Africa/Luanda' else coalesce(fl.accepted_at,fl.created_at) end),now()) else coalesce(fl.pickup_window_start,case when fl.pickup_date is not null then (fl.pickup_date+time '08:00') at time zone 'Africa/Luanda' else coalesce(fl.accepted_at,fl.created_at) end) end-pg_catalog.make_interval(mins=>coalesce(fl.schedule_buffer_before_minutes,p_buffer_before_minutes)),
  greatest(coalesce(fl.expected_arrival_at,coalesce(fl.pickup_window_start,case when fl.pickup_date is not null then (fl.pickup_date+time '08:00') at time zone 'Africa/Luanda' else coalesce(fl.accepted_at,fl.created_at) end)+pg_catalog.make_interval(mins=>coalesce(fl.route_duration_minutes,240))),coalesce(fl.pickup_window_end,coalesce(fl.pickup_window_start,case when fl.pickup_date is not null then (fl.pickup_date+time '08:00') at time zone 'Africa/Luanda' else coalesce(fl.accepted_at,fl.created_at) end)+interval '2 hours'),case when fl.status='in_transit' then now()+interval '4 hours' else now()+interval '30 minutes' end)+pg_catalog.make_interval(mins=>coalesce(fl.schedule_buffer_after_minutes,p_buffer_after_minutes)),'[)'
 ) && tstzrange(p_pickup_start-pg_catalog.make_interval(mins=>p_buffer_before_minutes),v_candidate_end,'[)')
 order by fl.pickup_window_start nulls last,fl.created_at limit 1;
 if found then
  v_existing_start:=coalesce(v_conflict.pickup_window_start,case when v_conflict.pickup_date is not null then (v_conflict.pickup_date+time '08:00') at time zone 'Africa/Luanda' else coalesce(v_conflict.accepted_at,v_conflict.created_at) end);
  raise exception 'Conflito de agenda: já tens a carga "%" entre % e %. Escolhe outro horário compatível.',v_conflict.product_name,to_char(v_existing_start at time zone 'Africa/Luanda','DD/MM/YYYY HH24:MI'),to_char(greatest(coalesce(v_conflict.expected_arrival_at,v_existing_start+pg_catalog.make_interval(mins=>coalesce(v_conflict.route_duration_minutes,240))),case when v_conflict.status='in_transit' then now()+interval '4 hours' else now()+interval '30 minutes' end) at time zone 'Africa/Luanda','DD/MM/YYYY HH24:MI') using errcode='23P01';
 end if;
end; $function$
;
revoke all on function private.assert_driver_freight_schedule_available(uuid,uuid,timestamptz,timestamptz,integer,integer,integer) from public,anon,authenticated;
