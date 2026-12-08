-- Reconstructed baseline for public.conversations.
--
-- Recovery provenance:
-- The clean replay reaches 20251215032037 and fails because this relation is
-- absent from the committed migration chain. This definition is reconstructed
-- from the linked project's read-only PostgreSQL catalog and the user-supplied
-- schema-only dump. It is not represented as the original historical DDL.
--
-- The duplicate user/participant foreign keys are retained because both
-- auth.users and public.users constraints exist in the linked schema.
-- Administrative SELECT access is intentionally left to the later
-- 20251215032037 migration.

CREATE TABLE public.conversations (
  id uuid NOT NULL DEFAULT uuid_generate_v4(),
  user_id uuid NOT NULL,
  title text NOT NULL,
  last_message text,
  last_timestamp timestamptz DEFAULT now(),
  unread_count integer DEFAULT 0,
  avatar text,
  created_at timestamptz DEFAULT now(),
  participant_id uuid,
  peer_user_id uuid,
  CONSTRAINT conversations_pkey PRIMARY KEY (id),
  CONSTRAINT conversations_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE,
  CONSTRAINT conversations_participant_id_fkey
    FOREIGN KEY (participant_id) REFERENCES auth.users(id),
  CONSTRAINT fk_conversations_user
    FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE,
  CONSTRAINT fk_conversations_participant
    FOREIGN KEY (participant_id) REFERENCES public.users(id) ON DELETE CASCADE,
  CONSTRAINT conversations_peer_user_id_fkey
    FOREIGN KEY (peer_user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX conversations_unique_pair
  ON public.conversations USING btree (
    LEAST(user_id, participant_id),
    GREATEST(user_id, participant_id)
  )
  WHERE participant_id IS NOT NULL;

CREATE INDEX idx_conversations_participant
  ON public.conversations USING btree (participant_id);

CREATE INDEX idx_conversations_user_id
  ON public.conversations USING btree (user_id);

CREATE INDEX idx_conversations_user_peer
  ON public.conversations USING btree (user_id, peer_user_id);

CREATE INDEX idx_conversations_user_timestamp
  ON public.conversations USING btree (user_id, last_timestamp DESC);

ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can manage their own conversations"
  ON public.conversations
  FOR ALL
  TO public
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
