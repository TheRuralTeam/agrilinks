CREATE OR REPLACE FUNCTION private.assert_driver_freight_schedule_available(p_driver_id uuid, p_freight_load_id uuid, p_pickup_start timestamp with time zone, p_pickup_end timestamp with time zone, p_route_duration_minutes integer, p_buffer_before_minutes integer DEFAULT 60, p_buffer_after_minutes integer DEFAULT 120)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_candidate_origin_lat double precision;
 v_candidate_origin_lng double precision;
 v_candidate_destination_lat double precision;
 v_candidate_destination_lng double precision;
 v_conflict_name text;
 v_conflict_start timestamptz;
 v_conflict_end timestamptz;
 v_reposition_minutes integer;
 v_candidate_end timestamptz;
begin
 if p_driver_id is null or p_pickup_start is null or p_pickup_end is null then raise exception 'Motorista e janela de recolha são obrigatórios.' using errcode='22023'; end if;
 if p_pickup_start<now()+interval '15 minutes' then raise exception 'A janela de recolha já começou ou está demasiado próxima. Escolhe um horário com pelo menos 15 minutos de antecedência.' using errcode='22023'; end if;
 if p_pickup_start>now()+interval '180 days' or p_pickup_end<=p_pickup_start or p_pickup_end>p_pickup_start+interval '4 hours' then raise exception 'A janela de recolha deve estar nos próximos 180 dias e ter no máximo quatro horas.' using errcode='22023'; end if;
 if p_route_duration_minutes is null or p_route_duration_minutes<1 or p_route_duration_minutes>10080 then raise exception 'A duração estimada da viagem é inválida.' using errcode='22023'; end if;
 if p_buffer_before_minutes not between 0 and 720 or p_buffer_after_minutes not between 0 and 720 then raise exception 'Intervalos de segurança inválidos.' using errcode='22023'; end if;

 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_driver_id::text,0));
 select fl.origin_lat::double precision,fl.origin_lng::double precision,
        fl.destination_lat::double precision,fl.destination_lng::double precision
 into v_candidate_origin_lat,v_candidate_origin_lng,v_candidate_destination_lat,v_candidate_destination_lng
 from public.freight_loads fl where fl.id=p_freight_load_id;
 if not found then raise exception 'Carga não encontrada para validação da agenda.' using errcode='22023'; end if;

 v_candidate_end:=greatest(p_pickup_start+pg_catalog.make_interval(mins=>p_route_duration_minutes),p_pickup_end);

 with commitments as (
  select fl.id as freight_load_id,fl.product_name,fl.status,
   coalesce(fl.pickup_window_start,case when fl.pickup_date is not null then (fl.pickup_date+time '08:00') at time zone 'Africa/Luanda' else coalesce(fl.accepted_at,fl.created_at) end) as start_at,
   greatest(
    coalesce(fl.expected_arrival_at,coalesce(fl.pickup_window_start,case when fl.pickup_date is not null then (fl.pickup_date+time '08:00') at time zone 'Africa/Luanda' else coalesce(fl.accepted_at,fl.created_at) end)+pg_catalog.make_interval(mins=>coalesce(fl.route_duration_minutes,240))),
    coalesce(fl.pickup_window_end,coalesce(fl.pickup_window_start,case when fl.pickup_date is not null then (fl.pickup_date+time '08:00') at time zone 'Africa/Luanda' else coalesce(fl.accepted_at,fl.created_at) end)+interval '2 hours')
   ) as end_at,
   coalesce(fl.schedule_buffer_before_minutes,p_buffer_before_minutes) as buffer_before,
   coalesce(fl.schedule_buffer_after_minutes,p_buffer_after_minutes) as buffer_after,
   fl.origin_lat::double precision as origin_lat,fl.origin_lng::double precision as origin_lng,
   fl.destination_lat::double precision as destination_lat,fl.destination_lng::double precision as destination_lng
  from public.freight_loads fl
  where fl.driver_id=p_driver_id and fl.id is distinct from p_freight_load_id
   and fl.status in ('accepted','at_pickup','in_transit')
   and fl.driver_delivery_confirmed_at is null and fl.buyer_receipt_confirmed_at is null
  union all
  select proposal.freight_load_id,proposal.product_name,'selected'::text,
   proposal.pickup_window_start,
   greatest(coalesce(proposal.pickup_window_end,proposal.pickup_window_start+interval '2 hours'),
    proposal.pickup_window_start+pg_catalog.make_interval(mins=>coalesce(proposal.route_duration_minutes,240))),
   p_buffer_before_minutes,p_buffer_after_minutes,
   coalesce(proposal.resolved_origin_lat,proposal.snapped_origin_lat,fl.origin_lat)::double precision,
   coalesce(proposal.resolved_origin_lng,proposal.snapped_origin_lng,fl.origin_lng)::double precision,
   coalesce(proposal.resolved_destination_lat,proposal.snapped_destination_lat,fl.destination_lat)::double precision,
   coalesce(proposal.resolved_destination_lng,proposal.snapped_destination_lng,fl.destination_lng)::double precision
  from public.freight_load_proposals proposal
  join public.freight_loads fl on fl.id=proposal.freight_load_id
  where proposal.driver_id=p_driver_id
   and proposal.freight_load_id is distinct from p_freight_load_id
   and proposal.status='selected'
   and proposal.pickup_window_start is not null
 ), enriched as (
  select commitments.*,
   case when commitments.destination_lat is not null and commitments.destination_lng is not null
      and v_candidate_origin_lat is not null and v_candidate_origin_lng is not null
    then ceil((6371.0*2*asin(sqrt(least(1.0,
      power(sin(radians((v_candidate_origin_lat-commitments.destination_lat)/2)),2)
      +cos(radians(commitments.destination_lat))*cos(radians(v_candidate_origin_lat))
      *power(sin(radians((v_candidate_origin_lng-commitments.destination_lng)/2)),2)
    )))*1.4/40.0*60.0))::integer else 0 end as reposition_to_candidate,
   case when v_candidate_destination_lat is not null and v_candidate_destination_lng is not null
      and commitments.origin_lat is not null and commitments.origin_lng is not null
    then ceil((6371.0*2*asin(sqrt(least(1.0,
      power(sin(radians((commitments.origin_lat-v_candidate_destination_lat)/2)),2)
      +cos(radians(v_candidate_destination_lat))*cos(radians(commitments.origin_lat))
      *power(sin(radians((commitments.origin_lng-v_candidate_destination_lng)/2)),2)
    )))*1.4/40.0*60.0))::integer else 0 end as reposition_from_candidate
  from commitments
 )
 select enriched.product_name,
  case when enriched.status='in_transit' then least(enriched.start_at,now()) else enriched.start_at end,
  greatest(enriched.end_at,case when enriched.status='in_transit' then now()+interval '4 hours' else now()+interval '30 minutes' end),
  case when enriched.start_at<=p_pickup_start then enriched.reposition_to_candidate else enriched.reposition_from_candidate end
 into v_conflict_name,v_conflict_start,v_conflict_end,v_reposition_minutes
 from enriched
 where case when enriched.start_at<=p_pickup_start then
   greatest(enriched.end_at,case when enriched.status='in_transit' then now()+interval '4 hours' else now()+interval '30 minutes' end)
     +pg_catalog.make_interval(mins=>greatest(enriched.buffer_after,enriched.reposition_to_candidate))
     +pg_catalog.make_interval(mins=>p_buffer_before_minutes)>p_pickup_start
  else
   v_candidate_end
     +pg_catalog.make_interval(mins=>greatest(p_buffer_after_minutes,enriched.reposition_from_candidate))
     +pg_catalog.make_interval(mins=>enriched.buffer_before)>enriched.start_at
  end
 order by enriched.start_at limit 1;

 if v_conflict_name is not null then
  raise exception 'Conflito de agenda com a carga "%": é necessário um intervalo adicional estimado de % minutos para reposicionamento entre destinos. Disponibilidade afectada até %.',
   v_conflict_name,v_reposition_minutes,to_char(v_conflict_end at time zone 'Africa/Luanda','DD/MM/YYYY HH24:MI')
   using errcode='23P01';
 end if;
end; $function$
;
revoke all on function private.assert_driver_freight_schedule_available(uuid,uuid,timestamptz,timestamptz,integer,integer,integer) from public,anon,authenticated;
