-- Remove legacy avatar policies already covered by the consolidated
-- storage.objects policies. The consolidated SELECT policy retains public
-- avatar reads; INSERT and DELETE retain owner-folder checks for avatars.
DROP POLICY IF EXISTS "Users can delete their profile images" ON storage.objects;
DROP POLICY IF EXISTS "Users can upload their profile images" ON storage.objects;
DROP POLICY IF EXISTS "Anyone can view profile images" ON storage.objects;
