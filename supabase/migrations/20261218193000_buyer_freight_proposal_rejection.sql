-- Buyer can explicitly reject a driver's pending freight offer without assigning the load.
-- The proposal and its event remain in the audit history; the load stays available.

ALTER TABLE public.freight_load_proposal_events
  DROP CONSTRAINT IF EXISTS freight_load_proposal_events_event_type_check;

ALTER TABLE public.freight_load_proposal_events
  ADD CONSTRAINT freight_load_proposal_events_event_type_check
  CHECK (event_type = ANY (ARRAY[
    'submitted'::text,
    'revised'::text,
    'selected'::text,
    'buyer_rejected'::text,
    'supplier_approved'::text,
    'supplier_rejected'::text,
    'superseded'::text,
    'withdrawn'::text,
    'assigned'::text,
    'legacy_imported'::text
  ])) NOT VALID;

ALTER TABLE public.freight_load_proposal_events
  VALIDATE CONSTRAINT freight_load_proposal_events_event_type_check;

CREATE OR REPLACE FUNCTION public.reject_freight_proposal_by_buyer(
  p_proposal_id uuid
)
RETURNS TABLE(id uuid, freight_load_id uuid, driver_id uuid, status text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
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
    RAISE EXCEPTION 'Only the buyer may reject a freight proposal' USING ERRCODE = '42501';
  END IF;

  SELECT po.* INTO v_order
  FROM public.pre_orders AS po
  WHERE po.id = v_load.pre_order_id
  FOR SHARE;

  IF NOT FOUND
    OR v_order.status IS DISTINCT FROM 'accepted'
    OR coalesce(v_order.payment_status, 'unpaid') <> 'unpaid'
    OR v_load.status NOT IN ('available', 'open', 'agendado')
    OR v_load.driver_id IS NOT NULL THEN
    RAISE EXCEPTION 'This order is no longer open for freight negotiation' USING ERRCODE = '40001';
  END IF;

  SELECT proposal.* INTO v_proposal
  FROM public.freight_load_proposals AS proposal
  WHERE proposal.id = p_proposal_id
    AND proposal.freight_load_id = v_load.id
  FOR UPDATE;

  IF NOT FOUND OR v_proposal.status IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'Only a pending freight proposal can be rejected by the buyer' USING ERRCODE = '40001';
  END IF;

  UPDATE public.freight_load_proposals AS proposal
  SET status = 'rejected',
      updated_at = now()
  WHERE proposal.id = v_proposal.id
  RETURNING proposal.* INTO v_proposal;

  INSERT INTO public.freight_load_proposal_events (
    proposal_id, freight_load_id, actor_id, event_type, revision, metadata
  ) VALUES (
    v_proposal.id,
    v_load.id,
    v_actor_id,
    'buyer_rejected',
    v_proposal.revision,
    jsonb_build_object('reason', 'buyer_rejected_driver_offer', 'price', v_proposal.price)
  );

  INSERT INTO public.notifications (user_id, type, title, message, metadata)
  VALUES
    (v_proposal.driver_id, 'freight_quote_update',
      'O comprador recusou a tua proposta',
      'O comprador recusou o preço apresentado. A carga continua disponível; podes rever as condições e apresentar uma nova proposta.',
      jsonb_build_object(
        'pre_order_id', v_proposal.pre_order_id,
        'freight_load_id', v_load.id,
        'freight_proposal_id', v_proposal.id,
        'path', '/cargas'
      )),
    (v_proposal.supplier_id, 'freight_quote_update',
      'Proposta de transporte recusada pelo comprador',
      'O comprador recusou uma proposta de transporte. A carga continua disponível para novas propostas.',
      jsonb_build_object(
        'pre_order_id', v_proposal.pre_order_id,
        'freight_load_id', v_load.id,
        'freight_proposal_id', v_proposal.id,
        'path', '/perfil?tab=orders'
      ));

  RETURN QUERY SELECT v_proposal.id, v_load.id, v_proposal.driver_id, v_proposal.status;
END;
$function$;

REVOKE ALL ON FUNCTION public.reject_freight_proposal_by_buyer(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reject_freight_proposal_by_buyer(uuid) TO authenticated;
