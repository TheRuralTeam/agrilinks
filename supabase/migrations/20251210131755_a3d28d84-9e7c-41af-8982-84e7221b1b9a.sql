-- Seed the support admin role only when the corresponding profile exists.
-- Clean replay does not contain production auth.users/public.users identities.
INSERT INTO public.user_roles (user_id, role)
SELECT 'eb918895-0477-4bba-b0b7-b12f23e15f9a'::uuid, 'admin'
WHERE EXISTS (
  SELECT 1 FROM public.users
  WHERE id = 'eb918895-0477-4bba-b0b7-b12f23e15f9a'::uuid
)
ON CONFLICT (user_id, role) DO NOTHING;
