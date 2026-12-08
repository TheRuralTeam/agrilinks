-- Trigger-only helpers are not client RPCs. Close EXECUTE for any such helpers
-- present in this schema history, without assuming every historical function exists.
DO $$
DECLARE
  v_function record;
BEGIN
  FOR v_function IN
    SELECT p.oid::regprocedure AS signature
    FROM pg_proc AS p
    JOIN pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = ANY (ARRAY[
        'sync_product_likes_count',
        'release_marketplace_reservation_on_status',
        'handle_updated_at',
        'touch_updated_at',
        'update_updated_at_column',
        'update_conversation_on_message',
        'set_message_conversation'
      ])
  LOOP
    EXECUTE format(
      'REVOKE EXECUTE ON FUNCTION %s FROM anon, authenticated',
      v_function.signature
    );
  END LOOP;
END;
$$;
