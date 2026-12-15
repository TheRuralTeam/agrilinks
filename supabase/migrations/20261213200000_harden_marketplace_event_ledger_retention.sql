-- Harden the marketplace event ledger as append-only audit history.
-- This is forward-only: it does not rewrite existing event rows or the remote migration ledger.

BEGIN;

-- The event ledger must outlive the business records it describes. RESTRICT is
-- defence in depth in addition to the application-level delete guards.
DO $foreign_keys$
DECLARE
  v_column text;
  v_parent_table text;
  v_attnum smallint;
  v_existing record;
  v_constraint_name text;
BEGIN
  FOR v_column, v_parent_table IN
    SELECT mapping.column_name, mapping.parent_table
    FROM (VALUES
      ('pre_order_id', 'pre_orders'),
      ('order_id', 'orders'),
      ('freight_load_id', 'freight_loads')
    ) AS mapping(column_name, parent_table)
  LOOP
    SELECT a.attnum
    INTO v_attnum
    FROM pg_attribute AS a
    WHERE a.attrelid = 'public.order_transaction_events'::regclass
      AND a.attname = v_column
      AND NOT a.attisdropped;

    IF v_attnum IS NULL THEN
      RAISE EXCEPTION 'ORDER_TRANSACTION_EVENTS_COLUMN_MISSING:%', v_column;
    END IF;

    FOR v_existing IN
      SELECT c.conname
      FROM pg_constraint AS c
      WHERE c.conrelid = 'public.order_transaction_events'::regclass
        AND c.contype = 'f'
        AND c.conkey = ARRAY[v_attnum]::smallint[]
    LOOP
      EXECUTE format(
        'ALTER TABLE public.order_transaction_events DROP CONSTRAINT %I',
        v_existing.conname
      );
    END LOOP;

    v_constraint_name := 'order_transaction_events_' || v_column || '_restrict_fkey';
    EXECUTE format(
      'ALTER TABLE public.order_transaction_events ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES public.%I(id) ON DELETE RESTRICT NOT VALID',
      v_constraint_name,
      v_column,
      v_parent_table
    );
    EXECUTE format(
      'ALTER TABLE public.order_transaction_events VALIDATE CONSTRAINT %I',
      v_constraint_name
    );
  END LOOP;
END;
$foreign_keys$;

-- Keep the low-level insert helper private to trusted trigger/function owners.
CREATE OR REPLACE FUNCTION public.record_order_transaction_event(
  p_event_type text,
  p_pre_order_id uuid DEFAULT NULL,
  p_order_id uuid DEFAULT NULL,
  p_freight_load_id uuid DEFAULT NULL,
  p_from_status text DEFAULT NULL,
  p_to_status text DEFAULT NULL,
  p_actor_id uuid DEFAULT NULL,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_id uuid;
BEGIN
  INSERT INTO public.order_transaction_events (
    pre_order_id, order_id, freight_load_id, event_type,
    from_status, to_status, actor_id, metadata
  )
  VALUES (
    p_pre_order_id, p_order_id, p_freight_load_id, p_event_type,
    p_from_status, p_to_status, COALESCE(p_actor_id, auth.uid()),
    COALESCE(p_metadata, '{}'::jsonb)
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.log_pre_order_transaction_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.record_order_transaction_event(
      'pre_order_created', NEW.id, NULL, NULL, NULL, NEW.status, NEW.user_id,
      jsonb_build_object('source', 'pre_orders')
    );
    RETURN NEW;
  END IF;

  -- These are deliberately independent IF statements: a single UPDATE may
  -- change the commercial state and payment state at the same time.
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    PERFORM public.record_order_transaction_event(
      'pre_order_status_changed', NEW.id, NULL, NULL, OLD.status, NEW.status,
      COALESCE(auth.uid(), NEW.user_id),
      jsonb_build_object('source', 'pre_orders')
    );
  END IF;

  IF NEW.payment_status IS DISTINCT FROM OLD.payment_status THEN
    PERFORM public.record_order_transaction_event(
      'payment_status_changed', NEW.id, NULL, NULL,
      OLD.payment_status, NEW.payment_status,
      COALESCE(auth.uid(), NEW.user_id),
      jsonb_build_object('source', 'pre_orders')
    );
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.log_order_transaction_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.record_order_transaction_event(
      'order_created', NEW.pre_order_id, NEW.id, NULL, NULL, NEW.status, NEW.user_id,
      jsonb_build_object('source', 'orders')
    );
    RETURN NEW;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    PERFORM public.record_order_transaction_event(
      'order_status_changed', NEW.pre_order_id, NEW.id, NULL,
      OLD.status, NEW.status, COALESCE(auth.uid(), NEW.user_id),
      jsonb_build_object('source', 'orders')
    );
  END IF;

  IF NEW.payment_status IS DISTINCT FROM OLD.payment_status THEN
    PERFORM public.record_order_transaction_event(
      'order_payment_status_changed', NEW.pre_order_id, NEW.id, NULL,
      OLD.payment_status, NEW.payment_status, COALESCE(auth.uid(), NEW.user_id),
      jsonb_build_object('source', 'orders')
    );
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.log_freight_transaction_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.record_order_transaction_event(
      'freight_created', NEW.pre_order_id, NEW.order_id, NEW.id, NULL, NEW.status,
      NEW.created_by, jsonb_build_object('source', 'freight_loads')
    );
    RETURN NEW;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    PERFORM public.record_order_transaction_event(
      'freight_status_changed', NEW.pre_order_id, NEW.order_id, NEW.id,
      OLD.status, NEW.status,
      COALESCE(auth.uid(), NEW.driver_id, OLD.driver_id, NEW.created_by),
      jsonb_build_object('source', 'freight_loads')
    );
  END IF;

  IF NEW.driver_id IS DISTINCT FROM OLD.driver_id THEN
    PERFORM public.record_order_transaction_event(
      'driver_assignment_changed', NEW.pre_order_id, NEW.order_id, NEW.id,
      OLD.status, NEW.status,
      COALESCE(auth.uid(), NEW.driver_id, OLD.driver_id, NEW.created_by),
      jsonb_build_object(
        'source', 'freight_loads',
        'previous_driver_id', OLD.driver_id,
        'current_driver_id', NEW.driver_id
      )
    );
  END IF;

  IF NEW.vehicle_id IS DISTINCT FROM OLD.vehicle_id THEN
    PERFORM public.record_order_transaction_event(
      'freight_vehicle_assignment_changed', NEW.pre_order_id, NEW.order_id, NEW.id,
      OLD.status, NEW.status,
      COALESCE(auth.uid(), NEW.driver_id, OLD.driver_id, NEW.created_by),
      jsonb_build_object(
        'source', 'freight_loads',
        'previous_vehicle_id', OLD.vehicle_id,
        'current_vehicle_id', NEW.vehicle_id
      )
    );
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.record_order_transaction_event(text,uuid,uuid,uuid,text,text,uuid,jsonb)
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.log_pre_order_transaction_event()
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.log_order_transaction_event()
  FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.log_freight_transaction_event()
  FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
