-- Canonicalize direct-message conversation lookup across both historical schemas.
-- Older clients populated peer_user_id; newer clients populated participant_id.
-- This migration does not move or delete messages: E2EE derives its key from the
-- original conversation_id, so moving ciphertext would make it undecryptable.

CREATE OR REPLACE FUNCTION public.get_or_create_conversation(
  p_user_id uuid,
  p_other_user_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_low uuid;
  v_high uuid;
  v_pair_key text;
  v_conv_id uuid;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED' USING errcode = '42501';
  END IF;

  IF p_user_id IS NULL OR p_other_user_id IS NULL OR p_user_id = p_other_user_id THEN
    RAISE EXCEPTION 'INVALID_PARTICIPANTS' USING errcode = '22023';
  END IF;

  IF v_actor IS DISTINCT FROM p_user_id AND v_actor IS DISTINCT FROM p_other_user_id THEN
    RAISE EXCEPTION 'FORBIDDEN' USING errcode = '42501';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = p_user_id)
     OR NOT EXISTS (SELECT 1 FROM public.users WHERE id = p_other_user_id) THEN
    RAISE EXCEPTION 'USER_NOT_FOUND' USING errcode = 'P0002';
  END IF;

  v_low := LEAST(p_user_id, p_other_user_id);
  v_high := GREATEST(p_user_id, p_other_user_id);
  v_pair_key := v_low::text || ':' || v_high::text;

  -- Serialize concurrent create requests for the same unordered participant pair.
  PERFORM pg_advisory_xact_lock(hashtextextended(v_pair_key, 0));

  SELECT c.id
    INTO v_conv_id
  FROM public.conversations AS c
  WHERE
    (c.user_id = v_low AND c.participant_id = v_high)
    OR (c.user_id = v_high AND c.participant_id = v_low)
    OR (c.user_id = v_low AND c.peer_user_id = v_high)
    OR (c.user_id = v_high AND c.peer_user_id = v_low)
    OR EXISTS (
      SELECT 1
      FROM public.messages AS m
      WHERE m.conversation_id = c.id
        AND (
          (m.sender_id = v_low AND m.receiver_id = v_high)
          OR (m.sender_id = v_high AND m.receiver_id = v_low)
        )
    )
  ORDER BY c.last_timestamp DESC NULLS LAST, c.created_at ASC
  LIMIT 1;

  IF v_conv_id IS NULL THEN
    INSERT INTO public.conversations (
      user_id,
      participant_id,
      peer_user_id,
      title,
      last_timestamp,
      unread_count
    )
    VALUES (
      v_low,
      v_high,
      v_high,
      'Conversa',
      now(),
      0
    )
    RETURNING id INTO v_conv_id;
  END IF;

  RETURN v_conv_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_or_create_conversation(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_or_create_conversation(uuid, uuid) TO authenticated;

DO $$
DECLARE
  v_definition text;
BEGIN
  SELECT pg_get_functiondef('public.get_or_create_conversation(uuid,uuid)'::regprocedure)
    INTO v_definition;

  IF position('peer_user_id' IN v_definition) = 0
     OR position('participant_id' IN v_definition) = 0
     OR position('pg_advisory_xact_lock' IN v_definition) = 0 THEN
    RAISE EXCEPTION 'Direct chat lookup must cover legacy participant columns and serialize creation';
  END IF;

  IF has_function_privilege('anon', 'public.get_or_create_conversation(uuid,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous role must not execute get_or_create_conversation';
  END IF;

  IF NOT has_function_privilege('authenticated', 'public.get_or_create_conversation(uuid,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Authenticated role must execute get_or_create_conversation';
  END IF;
END $$;
