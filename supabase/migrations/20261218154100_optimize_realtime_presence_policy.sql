-- Optimize authenticated identity lookups in the chat presence authorization policy.
-- Access semantics, target role and topic/participant checks remain unchanged.
BEGIN;

DROP POLICY IF EXISTS "Participantes autorizados podem subscrever presença do chat"
  ON realtime.messages;

CREATE POLICY "Participantes autorizados podem subscrever presença do chat"
  ON realtime.messages
  AS PERMISSIVE
  FOR SELECT
  TO authenticated
  USING (
    CASE
      WHEN realtime.topic() ~ '^chat-presence:[0-9a-fA-F-]{36}$'::text THEN
        EXISTS (
          SELECT 1
          FROM public.conversations c
          WHERE c.id = substring(realtime.topic() FROM 15)::uuid
            AND (
              (SELECT auth.uid()) = c.user_id
              OR (SELECT auth.uid()) = c.participant_id
              OR (SELECT auth.uid()) = c.peer_user_id
            )
        )
      WHEN realtime.topic() ~ '^user-presence:[0-9a-fA-F-]{36}$'::text THEN
        (
          (SELECT auth.uid()) = substring(realtime.topic() FROM 15)::uuid
          OR EXISTS (
            SELECT 1
            FROM public.conversations c
            WHERE (
              (SELECT auth.uid()) = c.user_id
              OR (SELECT auth.uid()) = c.participant_id
              OR (SELECT auth.uid()) = c.peer_user_id
            )
              AND (
                substring(realtime.topic() FROM 15)::uuid = c.user_id
                OR substring(realtime.topic() FROM 15)::uuid = c.participant_id
                OR substring(realtime.topic() FROM 15)::uuid = c.peer_user_id
              )
          )
          OR EXISTS (
            SELECT 1
            FROM public.messages m
            WHERE (
              (m.sender_id = (SELECT auth.uid())
                AND m.receiver_id = substring(realtime.topic() FROM 15)::uuid)
              OR
              (m.receiver_id = (SELECT auth.uid())
                AND m.sender_id = substring(realtime.topic() FROM 15)::uuid)
            )
          )
        )
      ELSE false
    END
  );

COMMIT;
