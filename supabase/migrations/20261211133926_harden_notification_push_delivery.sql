-- Serialize push delivery attempts and prevent concurrent duplicate sends.
ALTER TABLE public.notification_push_queue
  ADD COLUMN IF NOT EXISTS delivery_started_at timestamptz;

CREATE OR REPLACE FUNCTION public.claim_notification_push_queue(p_limit integer DEFAULT 25)
RETURNS SETOF public.notification_push_queue
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public,pg_temp
AS $$
BEGIN
  RETURN QUERY
  WITH claimed AS (
    SELECT q.id
    FROM public.notification_push_queue q
    WHERE (q.status='pending' AND q.next_attempt_at<=now())
       OR (q.status='processing' AND q.locked_at<now()-interval '2 minutes')
    ORDER BY q.created_at
    FOR UPDATE SKIP LOCKED
    LIMIT greatest(1,least(p_limit,100))
  )
  UPDATE public.notification_push_queue q
  SET status='processing',
      locked_at=now(),
      delivery_started_at=NULL,
      attempts=q.attempts+1,
      updated_at=now()
  FROM claimed c
  WHERE q.id=c.id
  RETURNING q.*;
END;
$$;

CREATE OR REPLACE FUNCTION public.begin_notification_push_delivery(p_id uuid,p_dispatch_token text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public,pg_temp
AS $$
DECLARE v_started integer;
BEGIN
  UPDATE public.notification_push_queue
  SET delivery_started_at=now(),updated_at=now()
  WHERE id=p_id
    AND dispatch_token=p_dispatch_token
    AND status='processing'
    AND locked_at>=now()-interval '2 minutes'
    AND delivery_started_at IS NULL;
  GET DIAGNOSTICS v_started = ROW_COUNT;
  RETURN v_started=1;
END;
$$;

CREATE OR REPLACE FUNCTION public.fail_notification_push_queue(p_id uuid,p_error text,p_retry boolean DEFAULT true)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path=public,pg_temp
AS $$
  UPDATE public.notification_push_queue
  SET status=CASE WHEN p_retry AND attempts<8 THEN 'pending' ELSE 'failed' END,
      next_attempt_at=CASE WHEN p_retry AND attempts<8 THEN now()+make_interval(mins=>least(1<<greatest(attempts-1,0),30)) ELSE next_attempt_at END,
      last_error=left(p_error,2000),
      locked_at=NULL,
      delivery_started_at=NULL,
      updated_at=now()
  WHERE id=p_id;
$$;

CREATE OR REPLACE FUNCTION public.complete_notification_push_queue(p_id uuid)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path=public,pg_temp
AS $$
  UPDATE public.notification_push_queue
  SET status='dispatched',dispatched_at=now(),locked_at=NULL,delivery_started_at=NULL,updated_at=now()
  WHERE id=p_id;
$$;

REVOKE ALL ON FUNCTION public.begin_notification_push_delivery(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.begin_notification_push_delivery(uuid,text) TO service_role;
REVOKE ALL ON FUNCTION public.claim_notification_push_queue(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_notification_push_queue(integer) TO service_role;
REVOKE ALL ON FUNCTION public.fail_notification_push_queue(uuid,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.fail_notification_push_queue(uuid,text,boolean) TO service_role;
REVOKE ALL ON FUNCTION public.complete_notification_push_queue(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.complete_notification_push_queue(uuid) TO service_role;

DO $$
BEGIN
  IF NOT has_function_privilege('service_role','public.begin_notification_push_delivery(uuid,text)','EXECUTE') THEN
    RAISE EXCEPTION 'service_role must be able to claim push delivery';
  END IF;
  IF has_function_privilege('anon','public.begin_notification_push_delivery(uuid,text)','EXECUTE')
     OR has_function_privilege('authenticated','public.begin_notification_push_delivery(uuid,text)','EXECUTE') THEN
    RAISE EXCEPTION 'push delivery claim must remain service_role-only';
  END IF;
END $$;
