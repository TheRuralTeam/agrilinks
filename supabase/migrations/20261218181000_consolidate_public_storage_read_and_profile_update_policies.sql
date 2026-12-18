BEGIN;

DROP POLICY IF EXISTS "Avatars são publicamente visíveis" ON storage.objects;
DROP POLICY IF EXISTS "Todos podem ver fotos de produtos" ON storage.objects;
CREATE POLICY "Public can view avatars and product photos"
ON storage.objects FOR SELECT TO public
USING (bucket_id = ANY (ARRAY['avatars'::text, 'product-photos'::text]));

DROP POLICY IF EXISTS "Users can update their profile images" ON storage.objects;
DROP POLICY IF EXISTS "Usuários podem atualizar seus avatares" ON storage.objects;
DROP POLICY IF EXISTS "Usuários podem atualizar seus avatars" ON storage.objects;
DROP POLICY IF EXISTS "Usuários podem atualizar suas próprias fotos" ON storage.objects;
CREATE POLICY "Owners update avatars and product photos"
ON storage.objects FOR UPDATE TO public
USING (
  bucket_id = ANY (ARRAY['avatars'::text, 'product-photos'::text])
  AND (SELECT auth.uid())::text = (storage.foldername(name))[1]
)
WITH CHECK (
  bucket_id = ANY (ARRAY['avatars'::text, 'product-photos'::text])
  AND (SELECT auth.uid())::text = (storage.foldername(name))[1]
);

COMMIT;
