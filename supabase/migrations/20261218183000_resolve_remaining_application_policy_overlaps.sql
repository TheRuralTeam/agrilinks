BEGIN;

DROP POLICY IF EXISTS "Root admins can manage all permissions" ON public.admin_permissions;
DROP POLICY IF EXISTS "Admin managers can revoke non-sensitive permissions" ON public.admin_permissions;
DROP POLICY IF EXISTS "Admin managers can grant non-sensitive permissions" ON public.admin_permissions;
DROP POLICY IF EXISTS "Users and admin managers can view permissions" ON public.admin_permissions;
CREATE POLICY "Authorized users read admin permissions" ON public.admin_permissions
FOR SELECT TO authenticated
USING (
  (SELECT auth.uid()) = user_id
  OR is_root_admin((SELECT auth.uid()))
  OR has_admin_permission((SELECT auth.uid()), 'manage_admins'::admin_permission)
);
CREATE POLICY "Root admins and managers grant permissions" ON public.admin_permissions
FOR INSERT TO authenticated
WITH CHECK (
  is_root_admin((SELECT auth.uid()))
  OR (
    permission <> ALL (ARRAY['manage_payments'::admin_permission, 'manage_admins'::admin_permission])
    AND has_admin_permission((SELECT auth.uid()), 'manage_admins'::admin_permission)
  )
);
CREATE POLICY "Root admins and managers revoke permissions" ON public.admin_permissions
FOR DELETE TO authenticated
USING (
  is_root_admin((SELECT auth.uid()))
  OR (
    permission <> ALL (ARRAY['manage_payments'::admin_permission, 'manage_admins'::admin_permission])
    AND has_admin_permission((SELECT auth.uid()), 'manage_admins'::admin_permission)
  )
);
CREATE POLICY "Root admins update permissions" ON public.admin_permissions
FOR UPDATE TO authenticated
USING (is_root_admin((SELECT auth.uid())))
WITH CHECK (is_root_admin((SELECT auth.uid())));

DROP POLICY IF EXISTS "Admins can manage driver licences" ON public.driver_licenses;
DROP POLICY IF EXISTS "Drivers can register own licence" ON public.driver_licenses;
DROP POLICY IF EXISTS "Drivers can view own licence" ON public.driver_licenses;
DROP POLICY IF EXISTS "Drivers can update own licence" ON public.driver_licenses;
CREATE POLICY "Drivers and compliance admins read licences" ON public.driver_licenses
FOR SELECT TO authenticated
USING (
  private.can_manage_driver_compliance()
  OR (driver_id = (SELECT auth.uid()) OR is_agrilink_admin())
);
CREATE POLICY "Drivers and compliance admins register licences" ON public.driver_licenses
FOR INSERT TO authenticated
WITH CHECK (
  private.can_manage_driver_compliance()
  OR (
    driver_id = (SELECT auth.uid())
    AND verification_status = 'pending_review'
    AND reviewed_at IS NULL
    AND reviewed_by IS NULL
    AND EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = (SELECT auth.uid())
        AND u.user_type::text = 'motorista'
    )
  )
);
CREATE POLICY "Drivers and compliance admins update licences" ON public.driver_licenses
FOR UPDATE TO authenticated
USING (private.can_manage_driver_compliance() OR driver_id = (SELECT auth.uid()))
WITH CHECK (private.can_manage_driver_compliance() OR driver_id = (SELECT auth.uid()));
CREATE POLICY "Compliance admins delete licences" ON public.driver_licenses
FOR DELETE TO authenticated
USING (private.can_manage_driver_compliance());

DROP POLICY IF EXISTS "Users can manage their own conversations" ON public.conversations;
DROP POLICY IF EXISTS "Admins podem ver todas as conversas" ON public.conversations;
DROP POLICY IF EXISTS "AgriLink admins can read dashboard conversations" ON public.conversations;
CREATE POLICY "Participants and admins read conversations" ON public.conversations
FOR SELECT TO public
USING (
  (SELECT auth.uid()) = user_id
  OR (SELECT auth.uid()) = participant_id
  OR (SELECT auth.uid()) = peer_user_id
  OR has_role((SELECT auth.uid()), 'admin'::app_role)
  OR is_agrilink_admin()
);
CREATE POLICY "Participants create conversations" ON public.conversations
FOR INSERT TO public
WITH CHECK (
  (SELECT auth.uid()) = user_id
  OR (SELECT auth.uid()) = participant_id
  OR (SELECT auth.uid()) = peer_user_id
);
CREATE POLICY "Participants update conversations" ON public.conversations
FOR UPDATE TO public
USING (
  (SELECT auth.uid()) = user_id
  OR (SELECT auth.uid()) = participant_id
  OR (SELECT auth.uid()) = peer_user_id
)
WITH CHECK (
  (SELECT auth.uid()) = user_id
  OR (SELECT auth.uid()) = participant_id
  OR (SELECT auth.uid()) = peer_user_id
);
CREATE POLICY "Participants delete conversations" ON public.conversations
FOR DELETE TO public
USING (
  (SELECT auth.uid()) = user_id
  OR (SELECT auth.uid()) = participant_id
  OR (SELECT auth.uid()) = peer_user_id
);

DROP POLICY IF EXISTS "AgriLink admins can read dashboard fichas_recebimento" ON public.fichas_recebimento;
DROP POLICY IF EXISTS "Admins and owners read receipt forms" ON public.fichas_recebimento;
CREATE POLICY "Admins and owners read receipt forms" ON public.fichas_recebimento
FOR SELECT TO public
USING (
  has_role((SELECT auth.uid()), 'admin'::app_role)
  OR (SELECT auth.uid()) = user_id
  OR is_agrilink_admin()
);

DROP POLICY IF EXISTS "Admins podem ver todas as mensagens" ON public.messages;
DROP POLICY IF EXISTS "Authorized admins and participants read messages" ON public.messages;
CREATE POLICY "Admins and participants read messages" ON public.messages
FOR SELECT TO public
USING (
  has_role((SELECT auth.uid()), 'admin'::app_role)
  OR is_agrilink_admin()
  OR (
    (
      (SELECT auth.uid()) = sender_id
      OR (SELECT auth.uid()) = receiver_id
      OR EXISTS (
        SELECT 1 FROM public.conversations c
        WHERE c.id = messages.conversation_id
          AND (SELECT auth.uid()) IN (c.user_id, c.participant_id, c.peer_user_id)
      )
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.chat_message_hidden h
      WHERE h.message_id = messages.id
        AND h.user_id = (SELECT auth.uid())
    )
  )
);

DROP POLICY IF EXISTS "Admins can insert notifications for any user" ON public.notifications;
DROP POLICY IF EXISTS "Definer and owners insert notifications" ON public.notifications;
CREATE POLICY "Admins definer and owners insert notifications" ON public.notifications
FOR INSERT TO public
WITH CHECK (
  CURRENT_USER = 'postgres'::name
  OR (SELECT auth.uid()) = user_id
  OR has_role((SELECT auth.uid()), 'admin'::app_role)
  OR has_role((SELECT auth.uid()), 'moderator'::app_role)
);
DROP POLICY IF EXISTS "Admins podem ver todas as notificações" ON public.notifications;
DROP POLICY IF EXISTS "Users and authorized admins read notifications" ON public.notifications;
CREATE POLICY "Users and admins read notifications" ON public.notifications
FOR SELECT TO public
USING (
  has_role((SELECT auth.uid()), 'admin'::app_role)
  OR is_agrilink_admin()
  OR (SELECT auth.uid()) = user_id
);

DROP POLICY IF EXISTS "Admins assistants and owners read pre-orders" ON public.pre_orders;
DROP POLICY IF EXISTS "Suppliers and authorized admins read pre-orders" ON public.pre_orders;
CREATE POLICY "Admins assistants buyers and suppliers read pre-orders" ON public.pre_orders
FOR SELECT TO public
USING (
  has_role((SELECT auth.uid()), 'admin'::app_role)
  OR is_support_agent((SELECT auth.uid()))
  OR (SELECT auth.uid()) = user_id
  OR is_agrilink_admin()
  OR (
    deleted_at IS NULL
    AND EXISTS (
      SELECT 1 FROM public.products product
      WHERE product.id = pre_orders.product_id
        AND product.user_id = (SELECT auth.uid())
    )
  )
);

-- Green Point is a legacy/optional module: production has these tables,
-- while the clean migration history may not. Apply admin policies only
-- when the corresponding relation is present.
DO $optional_green_point_policies$
BEGIN
  IF to_regclass('public.green_point_products') IS NOT NULL THEN
    EXECUTE $sql$DROP POLICY IF EXISTS "Admins manage green point products" ON public.green_point_products$sql$;
    EXECUTE $sql$CREATE POLICY "Admins insert green point products" ON public.green_point_products
      FOR INSERT TO authenticated WITH CHECK (is_agrilink_admin())$sql$;
    EXECUTE $sql$CREATE POLICY "Admins update green point products" ON public.green_point_products
      FOR UPDATE TO authenticated USING (is_agrilink_admin()) WITH CHECK (is_agrilink_admin())$sql$;
    EXECUTE $sql$CREATE POLICY "Admins delete green point products" ON public.green_point_products
      FOR DELETE TO authenticated USING (is_agrilink_admin())$sql$;
  END IF;

  IF to_regclass('public.green_points') IS NOT NULL THEN
    EXECUTE $sql$DROP POLICY IF EXISTS "Admins manage green points" ON public.green_points$sql$;
    EXECUTE $sql$CREATE POLICY "Admins insert green points" ON public.green_points
      FOR INSERT TO authenticated WITH CHECK (is_agrilink_admin())$sql$;
    EXECUTE $sql$CREATE POLICY "Admins update green points" ON public.green_points
      FOR UPDATE TO authenticated USING (is_agrilink_admin()) WITH CHECK (is_agrilink_admin())$sql$;
    EXECUTE $sql$CREATE POLICY "Admins delete green points" ON public.green_points
      FOR DELETE TO authenticated USING (is_agrilink_admin())$sql$;
  END IF;
END
$optional_green_point_policies$;

COMMIT;
