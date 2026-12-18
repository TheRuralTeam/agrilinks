-- Remove an exact duplicate public read policy for avatar objects.
-- The remaining policy preserves the same public-read behavior for the avatars bucket.
DROP POLICY IF EXISTS "Avatares são publicamente acessíveis" ON storage.objects;
