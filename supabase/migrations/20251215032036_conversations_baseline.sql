-- Reconstruct the production conversations table before the following
-- admin-policy migration. IF NOT EXISTS keeps this safe when the table is
-- already present in an existing environment.
CREATE TABLE IF NOT EXISTS public.conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  title text NOT NULL,
  last_message text,
  last_timestamp timestamptz DEFAULT now(),
  unread_count integer DEFAULT 0,
  avatar text,
  created_at timestamptz DEFAULT now(),
  participant_id uuid,
  peer_user_id uuid,
  CONSTRAINT conversations_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE,
  CONSTRAINT fk_conversations_user
    FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE,
  CONSTRAINT conversations_participant_id_fkey
    FOREIGN KEY (participant_id) REFERENCES auth.users(id),
  CONSTRAINT fk_conversations_participant
    FOREIGN KEY (participant_id) REFERENCES public.users(id) ON DELETE CASCADE,
  CONSTRAINT conversations_peer_user_id_fkey
    FOREIGN KEY (peer_user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_conversations_participant
  ON public.conversations (participant_id);
CREATE INDEX IF NOT EXISTS idx_conversations_user_id
  ON public.conversations (user_id);
CREATE INDEX IF NOT EXISTS idx_conversations_user_peer
  ON public.conversations (user_id, peer_user_id);
CREATE INDEX IF NOT EXISTS idx_conversations_user_timestamp
  ON public.conversations (user_id, last_timestamp DESC);
CREATE UNIQUE INDEX IF NOT EXISTS conversations_unique_user_peer
  ON public.conversations (user_id, peer_user_id)
  WHERE peer_user_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS conversations_unique_pair
  ON public.conversations (LEAST(user_id, participant_id), GREATEST(user_id, participant_id))
  WHERE participant_id IS NOT NULL;

ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
