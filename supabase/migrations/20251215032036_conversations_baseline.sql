-- Baseline da tabela de conversas.
-- A aplicação e migrations posteriores dependem desta relação, mas a cadeia
-- histórica não continha a sua criação. Definir a estrutura antes da primeira
-- policy/referência para que o replay limpo reproduza o contrato usado pela app.

CREATE TABLE IF NOT EXISTS public.conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  participant_id uuid,
  peer_user_id uuid,
  title text NOT NULL DEFAULT 'Conversa AgriLink',
  avatar text,
  last_message text,
  last_timestamp timestamptz DEFAULT now(),
  unread_count integer NOT NULL DEFAULT 0,
  created_at timestamptz DEFAULT now(),
  CONSTRAINT fk_conversations_user
    FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE,
  CONSTRAINT fk_conversations_participant
    FOREIGN KEY (participant_id) REFERENCES public.users(id) ON DELETE CASCADE,
  CONSTRAINT conversations_unread_count_nonnegative
    CHECK (unread_count >= 0)
);

CREATE INDEX IF NOT EXISTS idx_conversations_user_id
  ON public.conversations(user_id);
CREATE INDEX IF NOT EXISTS idx_conversations_participant_id
  ON public.conversations(participant_id);
CREATE INDEX IF NOT EXISTS idx_conversations_peer_user_id
  ON public.conversations(peer_user_id);
CREATE INDEX IF NOT EXISTS idx_conversations_last_timestamp
  ON public.conversations(last_timestamp DESC);

ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their conversations" ON public.conversations;
CREATE POLICY "Users can view their conversations"
  ON public.conversations
  FOR SELECT
  TO authenticated
  USING (
    auth.uid() = user_id
    OR auth.uid() = participant_id
    OR auth.uid() = peer_user_id
  );

DROP POLICY IF EXISTS "Users can update their conversations" ON public.conversations;
CREATE POLICY "Users can update their conversations"
  ON public.conversations
  FOR UPDATE
  TO authenticated
  USING (
    auth.uid() = user_id
    OR auth.uid() = participant_id
    OR auth.uid() = peer_user_id
  )
  WITH CHECK (
    auth.uid() = user_id
    OR auth.uid() = participant_id
    OR auth.uid() = peer_user_id
  );

-- Criar/recuperar uma conversa sem permitir que o cliente escolha outro
-- utilizador como identidade do chamador.
CREATE OR REPLACE FUNCTION public.get_or_create_conversation(
  p_user_id uuid,
  p_other_user_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_conversation_id uuid;
BEGIN
  IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'Não autorizado a criar conversa para outro utilizador'
      USING ERRCODE = '42501';
  END IF;

  IF p_other_user_id IS NULL OR p_other_user_id = p_user_id THEN
    RAISE EXCEPTION 'Participante inválido'
      USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = p_user_id)
     OR NOT EXISTS (SELECT 1 FROM public.users WHERE id = p_other_user_id) THEN
    RAISE EXCEPTION 'Um dos participantes não existe'
      USING ERRCODE = '23503';
  END IF;

  SELECT c.id
    INTO v_conversation_id
  FROM public.conversations AS c
  WHERE
    (c.user_id = p_user_id AND COALESCE(c.participant_id, c.peer_user_id) = p_other_user_id)
    OR
    (c.user_id = p_other_user_id AND COALESCE(c.participant_id, c.peer_user_id) = p_user_id)
  ORDER BY c.created_at DESC NULLS LAST
  LIMIT 1;

  IF v_conversation_id IS NOT NULL THEN
    RETURN v_conversation_id;
  END IF;

  INSERT INTO public.conversations (user_id, participant_id, title)
  VALUES (p_user_id, p_other_user_id, 'Conversa AgriLink')
  RETURNING id INTO v_conversation_id;

  RETURN v_conversation_id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_or_create_conversation(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_or_create_conversation(uuid, uuid) TO authenticated;

GRANT SELECT, UPDATE ON public.conversations TO authenticated;
