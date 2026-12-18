-- Consolidate Storage object policies only within identical command and role scopes.
-- Each new predicate is the exact OR-union of the prior permissive predicates.
BEGIN;

DROP POLICY IF EXISTS "Admins can delete Agrilink ad images" ON storage.objects;

DROP POLICY IF EXISTS "Admins can delete Green Point product images" ON storage.objects;

DROP POLICY IF EXISTS "Assigned drivers delete unsubmitted delivery evidence" ON storage.objects;

DROP POLICY IF EXISTS "Drivers delete unreferenced licence evidence" ON storage.objects;

DROP POLICY IF EXISTS "File owners can delete their private chat files" ON storage.objects;

DROP POLICY IF EXISTS "Marketplace buyers delete replaced payment proofs" ON storage.objects;

DROP POLICY IF EXISTS "Owners remove unarchived financial receipts" ON storage.objects;

DROP POLICY IF EXISTS "P2P application documents owner delete before review" ON storage.objects;

DROP POLICY IF EXISTS "P2P buyers remove unsubmitted payment proofs" ON storage.objects;

DROP POLICY IF EXISTS "Product owners can delete images from their own folder" ON storage.objects;

DROP POLICY IF EXISTS "Users can delete their profile images" ON storage.objects;

DROP POLICY IF EXISTS "Usuários podem deletar seus avatares" ON storage.objects;

DROP POLICY IF EXISTS "Vehicle owners delete unreferenced evidence" ON storage.objects;

CREATE POLICY "storage_objects_delete_authenticated_consolidated" ON storage.objects AS PERMISSIVE FOR DELETE TO "authenticated" USING (
  (((bucket_id = 'agrilink-ads'::text) AND is_agrilink_admin() AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)))
  OR (((bucket_id = 'green-point-products'::text) AND is_agrilink_admin() AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)))
  OR (((bucket_id = 'freight-delivery-evidence'::text) AND ((storage.foldername(name))[2] = (auth.uid())::text) AND (EXISTS ( SELECT 1
   FROM freight_loads fl
  WHERE (((fl.id)::text = (storage.foldername(objects.name))[1]) AND (fl.driver_id = auth.uid()) AND (fl.status = 'in_transit'::text) AND (NOT (EXISTS ( SELECT 1
           FROM freight_delivery_evidence de
          WHERE (de.freight_load_id = fl.id)))))))))
  OR (((bucket_id = 'driver-vehicle-documents'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text) AND ((storage.foldername(name))[2] = 'license'::text) AND (NOT (EXISTS ( SELECT 1
   FROM driver_licenses dl
  WHERE ((dl.driver_id = ( SELECT auth.uid() AS uid)) AND ((objects.name = dl.front_document_path) OR (objects.name = dl.back_document_path))))))))
  OR (((bucket_id = ANY (ARRAY['chat-files'::text, 'chatfiles'::text])) AND ((storage.foldername(name))[1] = (auth.uid())::text) AND (EXISTS ( SELECT 1
   FROM conversations c
  WHERE (((c.id)::text = (storage.foldername(objects.name))[2]) AND (((auth.uid() = c.user_id) OR (auth.uid() = c.participant_id)) OR (auth.uid() = c.peer_user_id)))))))
  OR (((bucket_id = 'marketplace-payment-proofs'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text) AND (NOT (EXISTS ( SELECT 1
   FROM payment_intents pi
  WHERE (pi.payment_proof_path = objects.name))))))
  OR (((bucket_id = 'financial-receipts'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text) AND (NOT (EXISTS ( SELECT 1
   FROM financial_receipt_archives a
  WHERE (a.storage_path = objects.name))))))
  OR (((bucket_id = 'p2p-application-documents'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text) AND (EXISTS ( SELECT 1
   FROM p2p_beneficiary_applications a
  WHERE (((a.id)::text = (storage.foldername(objects.name))[2]) AND (a.user_id = ( SELECT auth.uid() AS uid)) AND (a.status = ANY (ARRAY['pending'::text, 'under_review'::text])))))))
  OR (((bucket_id = 'p2p-payment-proofs'::text) AND ((storage.foldername(name))[2] = (auth.uid())::text) AND (EXISTS ( SELECT 1
   FROM p2p_orders order_row
  WHERE (((order_row.id)::text = (storage.foldername(objects.name))[1]) AND (order_row.buyer_id = auth.uid()) AND (order_row.status = 'payment_pending'::text) AND (order_row.buyer_payment_proof_path IS NULL))))))
  OR (((bucket_id = 'product-photos'::text) AND ((storage.foldername(name))[1] = (auth.uid())::text)))
  OR (((bucket_id = 'avatars'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)))
  OR (((bucket_id = 'avatars'::text) AND ((auth.uid())::text = (storage.foldername(name))[1])))
  OR (((bucket_id = 'driver-vehicle-documents'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text) AND (EXISTS ( SELECT 1
   FROM driver_vehicles v
  WHERE (((v.id)::text = (storage.foldername(objects.name))[2]) AND (v.driver_id = ( SELECT auth.uid() AS uid)) AND (NOT ((v.registration_document_path = objects.name) OR (v.insurance_document_path = objects.name) OR (v.inspection_document_path = objects.name) OR (objects.name = ANY (v.photo_paths)))))))))
);

DROP POLICY IF EXISTS "Usuários podem deletar seus avatars" ON storage.objects;

DROP POLICY IF EXISTS "Usuários podem deletar suas próprias fotos" ON storage.objects;

CREATE POLICY "storage_objects_delete_public_consolidated" ON storage.objects AS PERMISSIVE FOR DELETE TO public USING (
  (((bucket_id = 'avatars'::text) AND ((auth.uid())::text = (storage.foldername(name))[1])))
  OR (((bucket_id = 'product-photos'::text) AND ((auth.uid())::text = (storage.foldername(name))[1])))
);

DROP POLICY IF EXISTS "Admins can upload Agrilink ad images" ON storage.objects;

DROP POLICY IF EXISTS "Admins can upload Green Point product images" ON storage.objects;

DROP POLICY IF EXISTS "Admins upload marketplace payout proofs" ON storage.objects;

DROP POLICY IF EXISTS "Assigned drivers upload delivery evidence" ON storage.objects;

DROP POLICY IF EXISTS "Conversation participants can upload private chat files" ON storage.objects;

DROP POLICY IF EXISTS "Drivers upload own licence evidence" ON storage.objects;

DROP POLICY IF EXISTS "Marketplace buyers upload payment proofs" ON storage.objects;

DROP POLICY IF EXISTS "P2P application documents private owner upload" ON storage.objects;

DROP POLICY IF EXISTS "P2P buyers upload payment proofs" ON storage.objects;

DROP POLICY IF EXISTS "P2P dispute participants upload own evidence" ON storage.objects;

DROP POLICY IF EXISTS "Product owners can upload images to their own folder" ON storage.objects;

DROP POLICY IF EXISTS "Related users upload financial receipts" ON storage.objects;

DROP POLICY IF EXISTS "Suppliers upload assigned handover evidence" ON storage.objects;

DROP POLICY IF EXISTS "Users can upload their profile images" ON storage.objects;

DROP POLICY IF EXISTS "Usuários podem fazer upload de seus avatares" ON storage.objects;

DROP POLICY IF EXISTS "Vehicle owners upload own evidence" ON storage.objects;

DROP POLICY IF EXISTS "payment_custody_evidence_admin_insert" ON storage.objects;

CREATE POLICY "storage_objects_insert_authenticated_consolidated" ON storage.objects AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (
  (((bucket_id = 'agrilink-ads'::text) AND is_agrilink_admin() AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)))
  OR (((bucket_id = 'green-point-products'::text) AND is_agrilink_admin() AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)))
  OR (((bucket_id = 'marketplace-payout-proofs'::text) AND (is_root_admin(auth.uid()) OR has_role(auth.uid(), 'admin'::app_role))))
  OR (((bucket_id = 'freight-delivery-evidence'::text) AND ((storage.foldername(name))[2] = (auth.uid())::text) AND (EXISTS ( SELECT 1
   FROM freight_loads fl
  WHERE (((fl.id)::text = (storage.foldername(objects.name))[1]) AND (fl.driver_id = auth.uid()) AND (fl.status = 'in_transit'::text))))))
  OR (((bucket_id = ANY (ARRAY['chat-files'::text, 'chatfiles'::text])) AND ((storage.foldername(name))[1] = (auth.uid())::text) AND (EXISTS ( SELECT 1
   FROM conversations c
  WHERE (((c.id)::text = (storage.foldername(objects.name))[2]) AND (((auth.uid() = c.user_id) OR (auth.uid() = c.participant_id)) OR (auth.uid() = c.peer_user_id)))))))
  OR (((bucket_id = 'driver-vehicle-documents'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text) AND ((storage.foldername(name))[2] = 'license'::text) AND (name ~* '^[0-9a-f-]{36}/license/(front|back)-[0-9a-f-]{36}\.(pdf|jpg|jpeg|png|webp)$'::text) AND (lower(COALESCE((metadata ->> 'mimetype'::text), ''::text)) = ANY (ARRAY['application/pdf'::text, 'image/jpeg'::text, 'image/png'::text, 'image/webp'::text])) AND (EXISTS ( SELECT 1
   FROM users u
  WHERE ((u.id = ( SELECT auth.uid() AS uid)) AND ((u.user_type)::text = 'motorista'::text))))))
  OR (((bucket_id = 'marketplace-payment-proofs'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text) AND (lower(COALESCE((metadata ->> 'mimetype'::text), ''::text)) = ANY (ARRAY['application/pdf'::text, 'image/jpeg'::text, 'image/png'::text, 'image/webp'::text])) AND (EXISTS ( SELECT 1
   FROM payment_intents pi
  WHERE ((pi.id = ((storage.foldername(objects.name))[2])::uuid) AND (pi.user_id = ( SELECT auth.uid() AS uid)) AND (pi.provider_id = 'agrilink_authorized_recipient'::text) AND (pi.purpose = 'order_payment'::text) AND (pi.status = ANY (ARRAY['pending'::text, 'processing'::text])) AND ((pi.expires_at IS NULL) OR (pi.expires_at > now())) AND (pi.payment_proof_review_started_at IS NULL))))))
  OR (((bucket_id = 'p2p-application-documents'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text) AND ((storage.foldername(name))[2] IS NOT NULL)))
  OR (((bucket_id = 'p2p-payment-proofs'::text) AND ((storage.foldername(name))[2] = (auth.uid())::text) AND (lower(COALESCE((metadata ->> 'mimetype'::text), ''::text)) = ANY (ARRAY['application/pdf'::text, 'image/jpeg'::text, 'image/png'::text, 'image/webp'::text])) AND (EXISTS ( SELECT 1
   FROM p2p_orders order_row
  WHERE (((order_row.id)::text = (storage.foldername(objects.name))[1]) AND (order_row.buyer_id = auth.uid()) AND (order_row.status = 'payment_pending'::text) AND (order_row.buyer_payment_proof_path IS NULL) AND (order_row.expires_at > now()))))))
  OR (((bucket_id = 'p2p-dispute-evidence'::text) AND ((storage.foldername(name))[2] = (( SELECT auth.uid() AS uid))::text) AND (name ~ '^[0-9a-fA-F-]{36}/[0-9a-fA-F-]{36}/[A-Za-z0-9][A-Za-z0-9._-]{0,120}[.](pdf|jpg|jpeg|png|webp)$'::text) AND (EXISTS ( SELECT 1
   FROM ((p2p_disputes d
     JOIN p2p_orders o ON ((o.id = d.p2p_order_id)))
     LEFT JOIN p2p_beneficiaries b ON ((b.id = o.beneficiary_id)))
  WHERE (((d.id)::text = (storage.foldername(objects.name))[1]) AND (d.status = ANY (ARRAY['open'::text, 'under_review'::text])) AND ((o.buyer_id = ( SELECT auth.uid() AS uid)) OR (b.user_id = ( SELECT auth.uid() AS uid))))))))
  OR (((bucket_id = 'product-photos'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)))
  OR (((bucket_id = 'financial-receipts'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text) AND ((storage.foldername(name))[2] = ANY (ARRAY['p2p'::text, 'payment_reconciliation'::text, 'marketplace_payout'::text])) AND ((storage.foldername(name))[3] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'::text) AND (name ~* '^[0-9a-f-]{36}/(p2p|payment_reconciliation|marketplace_payout)/[0-9a-f-]{36}/[^/]+\.pdf$'::text) AND can_access_financial_receipt((storage.foldername(name))[2], ((storage.foldername(name))[3])::uuid, ( SELECT auth.uid() AS uid))))
  OR (((bucket_id = 'freight-handover-evidence'::text) AND ((storage.foldername(name))[2] = (auth.uid())::text) AND (EXISTS ( SELECT 1
   FROM freight_loads fl
  WHERE (((fl.id)::text = (storage.foldername(objects.name))[1]) AND (fl.supplier_id = auth.uid()) AND (fl.status = 'at_pickup'::text) AND (fl.driver_id IS NOT NULL))))))
  OR (((bucket_id = 'avatars'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)))
  OR (((bucket_id = 'avatars'::text) AND ((auth.uid())::text = (storage.foldername(name))[1])))
  OR (((bucket_id = 'driver-vehicle-documents'::text) AND ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text) AND ((storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'::text) AND (name ~* '^[0-9a-f-]{36}/[0-9a-f-]{36}/(registration|insurance|inspection|photo)-[0-9a-f-]{36}\.(jpg|jpeg|png|webp|pdf)$'::text) AND (EXISTS ( SELECT 1
   FROM (driver_vehicles v
     JOIN users u ON ((u.id = v.driver_id)))
  WHERE (((v.id)::text = (storage.foldername(objects.name))[2]) AND (v.driver_id = ( SELECT auth.uid() AS uid)) AND ((u.user_type)::text = 'motorista'::text))))))
  OR (((bucket_id = 'payment-custody-evidence'::text) AND has_admin_permission(auth.uid(), 'manage_payments'::admin_permission) AND (length(split_part(name, '/'::text, 1)) = 36) AND (split_part(name, '/'::text, 1) ~* '^[0-9a-f-]+'::text)))
);

DROP POLICY IF EXISTS "Anyone can view Agrilink ad images" ON storage.objects;

DROP POLICY IF EXISTS "Anyone can view Green Point product images" ON storage.objects;

DROP POLICY IF EXISTS "Anyone can view profile images" ON storage.objects;

CREATE POLICY "storage_objects_select_anon_authenticated_consolidated" ON storage.objects AS PERMISSIVE FOR SELECT TO "anon", "authenticated" USING (
  ((bucket_id = 'agrilink-ads'::text))
  OR ((bucket_id = 'green-point-products'::text))
  OR ((bucket_id = 'avatars'::text))
);

DROP POLICY IF EXISTS "Admins read marketplace payout proofs" ON storage.objects;

DROP POLICY IF EXISTS "Conversation participants can read legacy private chatfiles" ON storage.objects;

DROP POLICY IF EXISTS "Conversation participants can read referenced private chat file" ON storage.objects;

DROP POLICY IF EXISTS "Driving licence owners and admins read evidence" ON storage.objects;

DROP POLICY IF EXISTS "Freight participants read delivery evidence files" ON storage.objects;

DROP POLICY IF EXISTS "Freight participants read handover evidence files" ON storage.objects;

DROP POLICY IF EXISTS "Marketplace payment proof participants read" ON storage.objects;

DROP POLICY IF EXISTS "Owners can read legacy flat chat files" ON storage.objects;

DROP POLICY IF EXISTS "P2P application documents owner and reviewer read" ON storage.objects;

DROP POLICY IF EXISTS "P2P dispute evidence readable by authorized case actors" ON storage.objects;

DROP POLICY IF EXISTS "P2P participants read submitted payment proofs" ON storage.objects;

DROP POLICY IF EXISTS "Related users read archived financial receipts" ON storage.objects;

DROP POLICY IF EXISTS "Vehicle owners and admins read evidence" ON storage.objects;

DROP POLICY IF EXISTS "payment_custody_evidence_admin_select" ON storage.objects;

CREATE POLICY "storage_objects_select_authenticated_consolidated" ON storage.objects AS PERMISSIVE FOR SELECT TO "authenticated" USING (
  (((bucket_id = 'marketplace-payout-proofs'::text) AND (is_root_admin(auth.uid()) OR has_role(auth.uid(), 'admin'::app_role))))
  OR (((bucket_id = 'chatfiles'::text) AND (EXISTS ( SELECT 1
   FROM conversations c
  WHERE (((c.id)::text = (storage.foldername(objects.name))[2]) AND (((auth.uid() = c.user_id) OR (auth.uid() = c.participant_id)) OR (auth.uid() = c.peer_user_id)))))))
  OR (((bucket_id = 'chat-files'::text) AND (EXISTS ( SELECT 1
   FROM (conversations c
     JOIN messages m ON ((m.conversation_id = c.id)))
  WHERE (((c.id)::text = (storage.foldername(objects.name))[2]) AND (((auth.uid() = c.user_id) OR (auth.uid() = c.participant_id)) OR (auth.uid() = c.peer_user_id)) AND (m.deleted_for_everyone_at IS NULL) AND (m.files @> jsonb_build_array(jsonb_build_object('path', objects.name))))))))
  OR (((bucket_id = 'driver-vehicle-documents'::text) AND (private.can_manage_driver_compliance() OR ((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text)) AND ((storage.foldername(name))[2] = 'license'::text)))
  OR (((bucket_id = 'freight-delivery-evidence'::text) AND ((EXISTS ( SELECT 1
   FROM freight_loads fl
  WHERE (((fl.id)::text = (storage.foldername(objects.name))[1]) AND ((((auth.uid() = fl.buyer_id) OR (auth.uid() = fl.supplier_id)) OR (auth.uid() = fl.driver_id)) OR (auth.uid() = fl.created_by))))) OR has_role(auth.uid(), 'admin'::app_role))))
  OR (((bucket_id = 'freight-handover-evidence'::text) AND ((EXISTS ( SELECT 1
   FROM freight_loads fl
  WHERE (((fl.id)::text = (storage.foldername(objects.name))[1]) AND ((((auth.uid() = fl.created_by) OR (auth.uid() = fl.driver_id)) OR (auth.uid() = fl.supplier_id)) OR (auth.uid() = fl.buyer_id))))) OR is_agrilink_admin())))
  OR (((bucket_id = 'marketplace-payment-proofs'::text) AND (EXISTS ( SELECT 1
   FROM (((payment_intents pi
     LEFT JOIN pre_orders po ON ((po.id = pi.pre_order_id)))
     LEFT JOIN products pr ON ((pr.id = po.product_id)))
     LEFT JOIN freight_loads fl ON ((fl.pre_order_id = pi.pre_order_id)))
  WHERE ((pi.payment_proof_path = objects.name) AND ((pi.user_id = ( SELECT auth.uid() AS uid)) OR (pr.user_id = ( SELECT auth.uid() AS uid)) OR (fl.driver_id = ( SELECT auth.uid() AS uid)) OR is_root_admin(( SELECT auth.uid() AS uid)) OR has_admin_permission(( SELECT auth.uid() AS uid), 'manage_payments'::admin_permission)))))))
  OR (((bucket_id = ANY (ARRAY['chat-files'::text, 'chatfiles'::text])) AND (array_length(storage.foldername(name), 1) IS NULL) AND (owner_id = (auth.uid())::text)))
  OR (((bucket_id = 'p2p-application-documents'::text) AND (((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text) OR is_root_admin(( SELECT auth.uid() AS uid)) OR has_admin_permission(( SELECT auth.uid() AS uid), 'manage_payments'::admin_permission))))
  OR (((bucket_id = 'p2p-dispute-evidence'::text) AND (EXISTS ( SELECT 1
   FROM (p2p_dispute_evidence e
     JOIN p2p_disputes d ON ((d.id = e.dispute_id)))
  WHERE ((e.object_path = objects.name) AND (p2p_actor_can_view_order(d.p2p_order_id, ( SELECT auth.uid() AS uid)) OR ((d.assigned_to = ( SELECT auth.uid() AS uid)) AND is_support_agent(( SELECT auth.uid() AS uid))) OR is_root_admin(( SELECT auth.uid() AS uid)) OR has_role(( SELECT auth.uid() AS uid), 'admin'::app_role) OR has_admin_permission(( SELECT auth.uid() AS uid), 'manage_support'::admin_permission) OR has_admin_permission(( SELECT auth.uid() AS uid), 'manage_payments'::admin_permission)))))))
  OR (((bucket_id = 'p2p-payment-proofs'::text) AND (EXISTS ( SELECT 1
   FROM p2p_orders order_row
  WHERE (((order_row.id)::text = (storage.foldername(objects.name))[1]) AND (order_row.buyer_payment_proof_path = objects.name) AND ((order_row.buyer_id = auth.uid()) OR (EXISTS ( SELECT 1
           FROM p2p_beneficiaries beneficiary
          WHERE ((beneficiary.id = order_row.beneficiary_id) AND (beneficiary.user_id = auth.uid())))) OR is_root_admin(auth.uid()) OR has_admin_permission(auth.uid(), 'manage_payments'::admin_permission)))))))
  OR (((bucket_id = 'financial-receipts'::text) AND (EXISTS ( SELECT 1
   FROM financial_receipt_archives a
  WHERE ((a.storage_path = objects.name) AND can_access_financial_receipt(a.receipt_type, a.entity_id, ( SELECT auth.uid() AS uid)))))))
  OR (((bucket_id = 'driver-vehicle-documents'::text) AND (has_admin_permission(( SELECT auth.uid() AS uid), 'manage_users'::admin_permission) OR (((storage.foldername(name))[1] = (( SELECT auth.uid() AS uid))::text) AND (EXISTS ( SELECT 1
   FROM driver_vehicles v
  WHERE (((v.id)::text = (storage.foldername(objects.name))[2]) AND (v.driver_id = ( SELECT auth.uid() AS uid)))))))))
  OR (((bucket_id = 'payment-custody-evidence'::text) AND has_admin_permission(auth.uid(), 'manage_payments'::admin_permission)))
);

COMMIT;
