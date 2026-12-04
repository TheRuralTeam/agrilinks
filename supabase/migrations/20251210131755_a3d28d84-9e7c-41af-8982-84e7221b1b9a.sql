-- Optional bootstrap role for the support account.
-- A clean database may not contain application users yet; schema replay
-- must not depend on a hard-coded auth UUID or fail when the account is absent.
INSERT INTO public.user_roles (user_id, role)
SELECT app_user.id, 'admin'::app_role
FROM public.users AS app_user
JOIN auth.users AS auth_user ON auth_user.id = app_user.id
WHERE lower(auth_user.email) = lower('suporteagrilink@gmail.com')
ON CONFLICT (user_id, role) DO NOTHING;
