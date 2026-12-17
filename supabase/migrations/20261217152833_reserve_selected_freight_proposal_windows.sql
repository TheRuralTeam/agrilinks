CREATE OR REPLACE FUNCTION private.assert_driver_freight_schedule_available(p_driver_id uuid, p_freight_load_id uuid, p_pickup_start timestamp with time zone, p_pickup_end timestamp with time zone, p_route_duration_minutes integer, p_buffer_before_minutes integer DEFAULT 60, p_buffer_after_minutes integer DEFAULT 120)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_conflict_name text;
 v_conflict_start timestamptz;
 v_conflict_end timestamptz;
 v_candidate_end timestamptz;
begin
 if p_driver_id is null or p_pickup_start is null or p_pickup_end is null then raise exception 'Motorista e janela de recolha são obrigatórios.' using errcode='22023'; end if;
 if p_pickup_start<now()+interval '15 minutes' then raise exception 'A janela de recolha já começou ou está demasiado próxima. Escolhe um horário com pelo menos 15 minutos de antecedência.' using errcode='22023'; end if;
 if p_pickup_start>now()+interval '180 days' or p_pickup_end<=p_pickup_start or p_pickup_end>p_pickup_start+interval '4 hours' then raise exception 'A janela de recolha deve estar nos próximos 180 dias e ter no máximo quatro horas.' using errcode='22023'; end if;
 if p_route_duration_minutes is null or p_route_duration_minutes<1 or p_route_duration_minutes>10080 then raise exception 'A duração estimada da viagem é inválida.' using errcode='22023'; end if;
 if p_buffer_before_minutes not between 0 and 720 or p_buffer_after_minutes not between 0 and 720 then raise exception 'Intervalos de segurança inválidos.' using errcode='22023'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_driver_id::text,0));
 v_candidate_end:=greatest(p_pickup_start+pg_catalog.make_interval(mins=>p_route_duration_minutes),p_pickup_end)+pg_catalog.make_interval(mins=>p_buffer_after_minutes);

 with commitments as (
  select fl.id as freight_load_id,fl.product_name,fl.status,
   coalesce(fl.pickup_window_start,case when fl.pickup_date is not null then (fl.pickup_date+time '08:00') at time zone 'Africa/Luanda' else coalesce(fl.accepted_at,fl.created_at) end) as start_at,
   greatest(
    coalesce(fl.expected_arrival_at,coalesce(fl.pickup_window_start,case when fl.pickup_date is not null then (fl.pickup_date+time '08:00') at time zone 'Africa/Luanda' else coalesce(fl.accepted_at,fl.created_at) end)+pg_catalog.make_interval(mins=>coalesce(fl.route_duration_minutes,240))),
    coalesce(fl.pickup_window_end,coalesce(fl.pickup_window_start,case when fl.pickup_date is not null then (fl.pickup_date+time '08:00') at time zone 'Africa/Luanda' else coalesce(fl.accepted_at,fl.created_at) end)+interval '2 hours')
   ) as end_at,
   coalesce(fl.schedule_buffer_before_minutes,p_buffer_before_minutes) as buffer_before,
   coalesce(fl.schedule_buffer_after_minutes,p_buffer_after_minutes) as buffer_after
  from public.freight_loads fl
  where fl.driver_id=p_driver_id and fl.id is distinct from p_freight_load_id
   and fl.status in ('accepted','at_pickup','in_transit')
   and fl.driver_delivery_confirmed_at is null and fl.buyer_receipt_confirmed_at is null
  union all
  select proposal.freight_load_id,proposal.product_name,'selected'::text,
   proposal.pickup_window_start,
   greatest(coalesce(proposal.pickup_window_end,proposal.pickup_window_start+interval '2 hours'),
    proposal.pickup_window_start+pg_catalog.make_interval(mins=>coalesce(proposal.route_duration_minutes,240))),
   p_buffer_before_minutes,p_buffer_after_minutes
  from public.freight_load_proposals proposal
  where proposal.driver_id=p_driver_id
   and proposal.freight_load_id is distinct from p_freight_load_id
   and proposal.status='selected'
   and proposal.pickup_window_start is not null
 )
 select commitments.product_name,
  case when commitments.status='in_transit' then least(commitments.start_at,now()) else commitments.start_at end,
  greatest(commitments.end_at,case when commitments.status='in_transit' then now()+interval '4 hours' else now()+interval '30 minutes' end)
 into v_conflict_name,v_conflict_start,v_conflict_end
 from commitments
 where tstzrange(
   (case when commitments.status='in_transit' then least(commitments.start_at,now()) else commitments.start_at end)-pg_catalog.make_interval(mins=>commitments.buffer_before),
   greatest(commitments.end_at,case when commitments.status='in_transit' then now()+interval '4 hours' else now()+interval '30 minutes' end)+pg_catalog.make_interval(mins=>commitments.buffer_after),
   '[)'
 ) && tstzrange(p_pickup_start-pg_catalog.make_interval(mins=>p_buffer_before_minutes),v_candidate_end,'[)')
 order by commitments.start_at
 limit 1;
 if v_conflict_name is not null then
  raise exception 'Conflito de agenda: já tens a carga "%" entre % e %. Escolhe outro horário compatível.',
   v_conflict_name,
   to_char(v_conflict_start at time zone 'Africa/Luanda','DD/MM/YYYY HH24:MI'),
   to_char(v_conflict_end at time zone 'Africa/Luanda','DD/MM/YYYY HH24:MI')
   using errcode='23P01';
 end if;
end; $function$
;
CREATE OR REPLACE FUNCTION public.select_freight_proposal(p_proposal_id uuid)
 RETURNS TABLE(id uuid, freight_load_id uuid, status text)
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
  IF v_actor_id IS NULL OR p_proposal_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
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
  IF v_actor_id IS DISTINCT FROM v_load.buyer_id THEN
    RAISE EXCEPTION 'Only the buyer may select a freight proposal' USING ERRCODE = '42501';
  END IF;

  SELECT po.* INTO v_order
  FROM public.pre_orders AS po
  WHERE po.id = v_load.pre_order_id
  FOR SHARE;
  IF NOT FOUND OR v_order.status IS DISTINCT FROM 'accepted'
    OR coalesce(v_order.payment_status, 'unpaid') <> 'unpaid'
    OR v_load.status NOT IN ('available', 'open', 'agendado')
    OR v_load.driver_id IS NOT NULL THEN
    RAISE EXCEPTION 'This order is no longer open for freight selection' USING ERRCODE = '40001';
  END IF;

  SELECT proposal.* INTO v_proposal
  FROM public.freight_load_proposals AS proposal
  WHERE proposal.id = p_proposal_id
    AND proposal.freight_load_id = v_load.id
  FOR UPDATE;
  IF NOT FOUND OR v_proposal.status NOT IN ('pending', 'selected') THEN
    RAISE EXCEPTION 'This proposal is no longer available for selection' USING ERRCODE = '40001';
  END IF;
  IF v_proposal.status = 'selected' THEN
    RETURN QUERY SELECT v_proposal.id, v_proposal.freight_load_id, v_proposal.status;
    RETURN;
  END IF;

  PERFORM private.assert_driver_freight_schedule_available(
    v_proposal.driver_id,v_load.id,v_proposal.pickup_window_start,v_proposal.pickup_window_end,
    coalesce(v_proposal.route_duration_minutes,240),60,120
  );

  WITH superseded AS (
    UPDATE public.freight_load_proposals AS proposal
    SET status = 'superseded', updated_at = now()
    WHERE proposal.freight_load_id = v_load.id
      AND proposal.status = 'selected'
      AND proposal.id <> v_proposal.id
    RETURNING proposal.id, proposal.freight_load_id, proposal.revision
  )
  INSERT INTO public.freight_load_proposal_events (
    proposal_id, freight_load_id, actor_id, event_type, revision, metadata
  )
  SELECT superseded.id, superseded.freight_load_id, v_actor_id, 'superseded',
    superseded.revision, jsonb_build_object('reason', 'buyer_selected_another_proposal')
  FROM superseded;

  UPDATE public.freight_load_proposals AS proposal
  SET status = 'selected', selected_at = now(), updated_at = now()
  WHERE proposal.id = v_proposal.id
  RETURNING proposal.* INTO v_proposal;

  INSERT INTO public.freight_load_proposal_events (
    proposal_id, freight_load_id, actor_id, event_type, revision, metadata
  ) VALUES (
    v_proposal.id, v_load.id, v_actor_id, 'selected', v_proposal.revision,
    jsonb_build_object('price', v_proposal.price)
  );

  INSERT INTO public.notifications (user_id, type, title, message, metadata)
  VALUES
    (v_proposal.supplier_id, 'freight_quote',
      'Proposta de transporte seleccionada pelo comprador',
      format('O comprador seleccionou a proposta de %s %s. Confirma ou recusa a atribuição no teu perfil.',
        to_char(v_proposal.price, 'FM999G999G999G990D00'), v_proposal.currency),
      jsonb_build_object('pre_order_id', v_proposal.pre_order_id,
        'freight_load_id', v_load.id, 'freight_proposal_id', v_proposal.id,
        'path', '/perfil?tab=orders')),
    (v_proposal.driver_id, 'freight_quote_update',
      'A tua proposta foi seleccionada',
      'O comprador seleccionou a tua proposta. A atribuição só fica concluída depois da aprovação do fornecedor.',
      jsonb_build_object('pre_order_id', v_proposal.pre_order_id,
        'freight_load_id', v_load.id, 'freight_proposal_id', v_proposal.id,
        'path', '/cargas'));

  RETURN QUERY SELECT v_proposal.id, v_proposal.freight_load_id, v_proposal.status;
END;
$function$
;
revoke all on function private.assert_driver_freight_schedule_available(uuid,uuid,timestamptz,timestamptz,integer,integer,integer) from public,anon,authenticated;
