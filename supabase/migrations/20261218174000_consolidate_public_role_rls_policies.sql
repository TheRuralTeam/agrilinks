BEGIN;

DROP POLICY IF EXISTS "Admins podem ver todas as indicações" ON public.agent_referrals;
DROP POLICY IF EXISTS "Agentes podem ver suas indicações" ON public.agent_referrals;
CREATE POLICY "Admins and agents read referrals"
ON public.agent_referrals FOR SELECT TO public
USING (has_role((SELECT auth.uid()), 'admin'::app_role) OR (SELECT auth.uid()) = agent_id);

DROP POLICY IF EXISTS "Admins podem ver todas as fichas" ON public.fichas_recebimento;
DROP POLICY IF EXISTS "Usuários podem ver suas próprias fichas" ON public.fichas_recebimento;
CREATE POLICY "Admins and owners read receipt forms"
ON public.fichas_recebimento FOR SELECT TO public
USING (has_role((SELECT auth.uid()), 'admin'::app_role) OR (SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Admins podem ver todos os pedidos" ON public.orders;
DROP POLICY IF EXISTS "Assistentes podem ver todos os pedidos" ON public.orders;
DROP POLICY IF EXISTS "Usuários podem ver seus próprios pedidos" ON public.orders;
DROP POLICY IF EXISTS "Vendedores podem ver pedidos de seus produtos" ON public.orders;
CREATE POLICY "Admins assistants buyers and sellers read orders"
ON public.orders FOR SELECT TO public
USING (
  has_role((SELECT auth.uid()), 'admin'::app_role)
  OR is_support_agent((SELECT auth.uid()))
  OR (SELECT auth.uid()) = user_id
  OR EXISTS (
    SELECT 1 FROM public.products p
    WHERE p.id = orders.product_id
      AND p.user_id = (SELECT auth.uid())
  )
);

DROP POLICY IF EXISTS "Admins podem atualizar todos os pedidos" ON public.orders;
DROP POLICY IF EXISTS "Assistentes podem atualizar status dos pedidos" ON public.orders;
DROP POLICY IF EXISTS "Usuários podem atualizar seus próprios pedidos" ON public.orders;
CREATE POLICY "Admins assistants and owners update orders"
ON public.orders FOR UPDATE TO public
USING (
  has_role((SELECT auth.uid()), 'admin'::app_role)
  OR is_support_agent((SELECT auth.uid()))
  OR (SELECT auth.uid()) = user_id
)
WITH CHECK (
  has_role((SELECT auth.uid()), 'admin'::app_role)
  OR is_support_agent((SELECT auth.uid()))
  OR (SELECT auth.uid()) = user_id
);

DROP POLICY IF EXISTS "Admins veem todas verificações" ON public.product_verifications;
DROP POLICY IF EXISTS "Comprador vê suas verificações" ON public.product_verifications;
DROP POLICY IF EXISTS "Produtor vê suas verificações" ON public.product_verifications;
CREATE POLICY "Admins buyers and producers read product verifications"
ON public.product_verifications FOR SELECT TO public
USING (
  has_role((SELECT auth.uid()), 'admin'::app_role)
  OR (SELECT auth.uid()) = buyer_id
  OR (SELECT auth.uid()) = producer_id
);

DROP POLICY IF EXISTS "Admins podem ver todas mensagens de suporte" ON public.support_messages;
DROP POLICY IF EXISTS "Usuários podem ver suas mensagens de suporte" ON public.support_messages;
CREATE POLICY "Admins and owners read support messages"
ON public.support_messages FOR SELECT TO public
USING (has_role((SELECT auth.uid()), 'admin'::app_role) OR (SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Admins podem ver todas as transações" ON public.transactions;
DROP POLICY IF EXISTS "Usuários podem ver suas transações" ON public.transactions;
CREATE POLICY "Admins and wallet owners read transactions"
ON public.transactions FOR SELECT TO public
USING (
  has_role((SELECT auth.uid()), 'admin'::app_role)
  OR EXISTS (
    SELECT 1 FROM public.wallets
    WHERE wallets.id = transactions.wallet_id
      AND wallets.user_id = (SELECT auth.uid())
  )
);

DROP POLICY IF EXISTS "Admins podem ver todas as carteiras" ON public.wallets;
DROP POLICY IF EXISTS "Usuários podem ver sua própria carteira" ON public.wallets;
CREATE POLICY "Admins and owners read wallets"
ON public.wallets FOR SELECT TO public
USING (has_role((SELECT auth.uid()), 'admin'::app_role) OR (SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Admins podem ver todas as sessões" ON public.work_sessions;
DROP POLICY IF EXISTS "Assistentes podem ver suas próprias sessões" ON public.work_sessions;
CREATE POLICY "Admins and owners read work sessions"
ON public.work_sessions FOR SELECT TO public
USING (has_role((SELECT auth.uid()), 'admin'::app_role) OR (SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Admins podem ver todos os usuários" ON public.users;
DROP POLICY IF EXISTS "Assistentes podem ver usuários para entregas" ON public.users;
DROP POLICY IF EXISTS "Users can read own data" ON public.users;
CREATE POLICY "Admins assistants and users read user records"
ON public.users FOR SELECT TO public
USING (
  has_role((SELECT auth.uid()), 'admin'::app_role)
  OR is_support_agent((SELECT auth.uid()))
  OR (SELECT auth.uid()) = id
);

DROP POLICY IF EXISTS "Admins podem atualizar status de verificação" ON public.users;
DROP POLICY IF EXISTS "Users can update own data" ON public.users;
DROP POLICY IF EXISTS "Usuários podem atualizar seus próprios dados" ON public.users;
CREATE POLICY "Admins and users update user records"
ON public.users FOR UPDATE TO public
USING (
  has_role((SELECT auth.uid()), 'admin'::app_role)
  OR (SELECT auth.uid()) = id
)
WITH CHECK (
  has_role((SELECT auth.uid()), 'admin'::app_role)
  OR (SELECT auth.uid()) = id
);

COMMIT;
