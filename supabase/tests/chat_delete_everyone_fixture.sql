CREATE EXTENSION IF NOT EXISTS pgcrypto;
DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END;
$roles$;

CREATE SCHEMA IF NOT EXISTS auth;
GRANT USAGE ON SCHEMA auth TO authenticated;
CREATE TABLE auth.users(id uuid PRIMARY KEY);
CREATE OR REPLACE FUNCTION auth.uid()
RETURNS uuid LANGUAGE sql STABLE
AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid; $$;

CREATE SCHEMA IF NOT EXISTS storage;
CREATE TABLE storage.buckets(id text PRIMARY KEY, public boolean NOT NULL DEFAULT false);
CREATE TABLE storage.objects(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_id text NOT NULL,
  name text NOT NULL,
  owner_id text
);
CREATE OR REPLACE FUNCTION storage.foldername(p_name text)
RETURNS text[] LANGUAGE sql IMMUTABLE
AS $$
  SELECT CASE WHEN position('/' in p_name)=0 THEN NULL::text[]
    ELSE string_to_array(regexp_replace(p_name, '/[^/]+$', ''), '/') END;
$$;

CREATE TABLE public.conversations(
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  participant_id uuid,
  peer_user_id uuid
);
CREATE TABLE public.messages(
  id uuid PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES public.conversations(id),
  sender_id uuid NOT NULL,
  receiver_id uuid NOT NULL,
  content text NOT NULL,
  files jsonb,
  read boolean DEFAULT false,
  created_at timestamptz DEFAULT now()
);

INSERT INTO auth.users(id) VALUES
 ('00000000-0000-4000-8000-000000000001'),
 ('00000000-0000-4000-8000-000000000002'),
 ('00000000-0000-4000-8000-000000000003');
INSERT INTO public.conversations(id,user_id,participant_id) VALUES
 ('10000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002');
INSERT INTO public.messages(id,conversation_id,sender_id,receiver_id,content,files) VALUES
 ('20000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000002',
  'agrilink-e2ee:fixture-ciphertext',
  '[{"path":"00000000-0000-4000-8000-000000000001/10000000-0000-4000-8000-000000000001/30000000-0000-4000-8000-000000000001","encrypted":true,"sender_id":"00000000-0000-4000-8000-000000000001"}]'::jsonb),
 ('20000000-0000-4000-8000-000000000002',
  '10000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000002',
  'agrilink-e2ee:fixture-ciphertext-2', null);
INSERT INTO storage.buckets(id,public) VALUES ('chat-files',false),('chatfiles',false);
INSERT INTO storage.objects(bucket_id,name,owner_id) VALUES
 ('chat-files','00000000-0000-4000-8000-000000000001/10000000-0000-4000-8000-000000000001/30000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001'),
 ('chatfiles','00000000-0000-4000-8000-000000000001/10000000-0000-4000-8000-000000000001/40000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001');

ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Participants can read fixture messages"
ON public.messages FOR SELECT TO authenticated
USING (auth.uid() IN (sender_id, receiver_id));
CREATE POLICY "Participants can update fixture messages"
ON public.messages FOR UPDATE TO authenticated
USING (auth.uid() IN (sender_id, receiver_id))
WITH CHECK (auth.uid() IN (sender_id, receiver_id));
CREATE POLICY "Conversation participants can read private chat files"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id IN ('chat-files','chatfiles')
  AND EXISTS (
    SELECT 1 FROM public.conversations c
    WHERE c.id::text=(storage.foldername(name))[2]
      AND auth.uid() IN (c.user_id,c.participant_id,c.peer_user_id)
  )
);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA storage TO authenticated;
GRANT SELECT ON public.messages, public.conversations, storage.objects TO authenticated;
GRANT UPDATE ON public.messages TO authenticated;
GRANT SELECT ON storage.buckets TO authenticated;
GRANT DELETE ON storage.objects TO authenticated;
