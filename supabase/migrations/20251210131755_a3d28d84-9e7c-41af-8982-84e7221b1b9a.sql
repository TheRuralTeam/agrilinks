-- Grant the bootstrap admin role only when the account already exists.
-- Production has this account; clean replay intentionally has no real user data.
-- Resolve the identity by its existing public.users/auth.users records instead
-- of embedding a production UUID or requiring seeded auth data.
INSERT INTO public.user_roles (user_id, role)
SELECT u.id, 'admin'
FROM public.users AS u
JOIN auth.users AS au ON au.id = u.id
WHERE lower(u.email) = lower('suporteagrilink@gmail.com')
ON CONFLICT DO NOTHING;
