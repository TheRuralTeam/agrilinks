BEGIN;

DROP POLICY IF EXISTS "AgriLink admins can read dashboard messages" ON public.messages;
DROP POLICY IF EXISTS "Participantes podem ler as suas mensagens" ON public.messages;
CREATE POLICY "Authorized admins and participants read messages"
ON public.messages FOR SELECT TO authenticated
USING (
  is_agrilink_admin()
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

DROP POLICY IF EXISTS "AgriLink admins can read dashboard notifications" ON public.notifications;
DROP POLICY IF EXISTS "Usuários podem ver suas próprias notificações" ON public.notifications;
CREATE POLICY "Users and authorized admins read notifications"
ON public.notifications FOR SELECT TO authenticated
USING (is_agrilink_admin() OR (SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "AgriLink admins can read dashboard payment_intents" ON public.payment_intents;
DROP POLICY IF EXISTS "Users can view their payment intents" ON public.payment_intents;
CREATE POLICY "Users and authorized admins read payment intents"
ON public.payment_intents FOR SELECT TO authenticated
USING (is_agrilink_admin() OR (SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "AgriLink admins can read dashboard pre_orders" ON public.pre_orders;
DROP POLICY IF EXISTS "Fornecedores podem ver pré-compras dos seus produtos" ON public.pre_orders;
CREATE POLICY "Suppliers and authorized admins read pre-orders"
ON public.pre_orders FOR SELECT TO authenticated
USING (
  is_agrilink_admin()
  OR (
    deleted_at IS NULL
    AND EXISTS (
      SELECT 1 FROM public.products product
      WHERE product.id = pre_orders.product_id
        AND product.user_id = (SELECT auth.uid())
    )
  )
);

DROP POLICY IF EXISTS "Admins podem ver todos os produtos" ON public.products;
DROP POLICY IF EXISTS "AgriLink admins can read dashboard products" ON public.products;
DROP POLICY IF EXISTS "Assistentes podem ver todos os produtos" ON public.products;
CREATE POLICY "Admins and support agents read all products"
ON public.products FOR SELECT TO authenticated
USING (
  has_role((SELECT auth.uid()), 'admin'::app_role)
  OR is_agrilink_admin()
  OR is_support_agent((SELECT auth.uid()))
);

DROP POLICY IF EXISTS "AgriLink admins can read dashboard sourcing_requests" ON public.sourcing_requests;
DROP POLICY IF EXISTS "Sourcing managers can read requests" ON public.sourcing_requests;
CREATE POLICY "Sourcing managers and authorized admins read requests"
ON public.sourcing_requests FOR SELECT TO authenticated
USING (
  is_agrilink_admin()
  OR has_admin_permission((SELECT auth.uid()), 'manage_sourcing'::admin_permission)
);

DROP POLICY IF EXISTS "Admin managers can read all roles" ON public.user_roles;
DROP POLICY IF EXISTS "Users can view own roles" ON public.user_roles;
CREATE POLICY "Users and admin managers read user roles"
ON public.user_roles FOR SELECT TO authenticated
USING (
  is_root_admin((SELECT auth.uid()))
  OR has_admin_permission((SELECT auth.uid()), 'manage_admins'::admin_permission)
  OR (SELECT auth.uid()) = user_id
);

COMMIT;
