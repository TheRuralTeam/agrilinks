-- Reconstructed baseline for public.notifications.
--
-- Recovery provenance:
-- The clean migration replay proved that the original table-creation migration
-- is absent from the repository. This baseline is reconstructed from the
-- read-only production catalog snapshot captured on 2026-12-08 and the
-- repository's downstream migration dependencies.
--
-- This is NOT claimed to be the original historical migration. Keep later
-- policy and delivery changes in their owning migrations.
--
-- The dual user_id foreign keys are intentionally preserved because both
-- constraints exist in the linked schema. Do not collapse them without a
-- separate identity-model review.

CREATE TABLE public.notifications (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  type text NOT NULL,
  title text NOT NULL,
  message text NOT NULL,
  read boolean NOT NULL DEFAULT false,
  metadata jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notifications_pkey PRIMARY KEY (id),
  CONSTRAINT fk_notifications_user
    FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE,
  CONSTRAINT notifications_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE
);

CREATE INDEX idx_notifications_created_at
  ON public.notifications USING btree (created_at DESC);

CREATE INDEX idx_notifications_type
  ON public.notifications USING btree (type);

CREATE INDEX idx_notifications_user_id
  ON public.notifications USING btree (user_id);

CREATE INDEX idx_notifications_user_id_read
  ON public.notifications USING btree (user_id, read);

CREATE INDEX idx_notifications_user_type_read
  ON public.notifications USING btree (user_id, type, read);

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- Re-establish the recipient-scoped access contract present in the live
-- catalog. Later migrations may tighten or replace these policies.
CREATE POLICY "Users can create own notifications"
  ON public.notifications
  FOR INSERT
  TO public
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Usuários podem deletar suas próprias notificações"
  ON public.notifications
  FOR DELETE
  TO public
  USING (auth.uid() = user_id);

CREATE POLICY "Usuários podem ver suas próprias notificações"
  ON public.notifications
  FOR SELECT
  TO public
  USING (auth.uid() = user_id);

CREATE POLICY "Admins podem ver todas as notificações"
  ON public.notifications
  FOR SELECT
  TO public
  USING (public.has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Definer can insert notifications"
  ON public.notifications
  FOR INSERT
  TO public
  WITH CHECK (CURRENT_USER = 'postgres'::name);
