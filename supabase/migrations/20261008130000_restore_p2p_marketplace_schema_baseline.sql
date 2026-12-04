-- The original P2P schema baseline was archived and was not included in the
-- active migration chain. Production already has these objects, so this is a
-- strict no-op there. A clean replay creates the missing baseline before the
-- P2P workflow RPC migrations execute. Do not use this migration to reset or
-- replace policies on an already-provisioned production schema.

DO $baseline$
BEGIN
  IF to_regclass('public.p2p_beneficiary_accounts') IS NULL THEN
    EXECUTE $ddl$CREATE TABLE IF NOT EXISTS public.p2p_beneficiary_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','under_review','approved','rejected','suspended')),
  legal_name text NOT NULL, phone text, requested_channels text[] NOT NULL DEFAULT '{}', notes text,
  reviewed_by uuid REFERENCES public.users(id), reviewed_at timestamptz, rejection_reason text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
)$ddl$;
    EXECUTE $ddl$CREATE UNIQUE INDEX IF NOT EXISTS ux_p2p_application_active
  ON public.p2p_beneficiary_applications(user_id) WHERE status IN ('pending','under_review')$ddl$;
    EXECUTE $ddl$CREATE TABLE IF NOT EXISTS public.p2p_beneficiaries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES public.users(id) ON DELETE RESTRICT,
  application_id uuid REFERENCES public.p2p_beneficiary_applications(id),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','paused','suspended','revoked')),
  verified_at timestamptz, verified_by uuid REFERENCES public.users(id), approved_at timestamptz, approved_by uuid REFERENCES public.users(id),
  daily_limit numeric(15,2) NOT NULL DEFAULT 0 CHECK (daily_limit>=0), monthly_limit numeric(15,2) NOT NULL DEFAULT 0 CHECK (monthly_limit>=0),
  per_transaction_limit numeric(15,2) NOT NULL DEFAULT 0 CHECK (per_transaction_limit>=0), simultaneous_limit integer NOT NULL DEFAULT 3 CHECK (simultaneous_limit BETWEEN 1 AND 100),
  availability_status text NOT NULL DEFAULT 'offline' CHECK (availability_status IN ('online','busy','offline')),
  completion_rate numeric(5,2) NOT NULL DEFAULT 0 CHECK (completion_rate BETWEEN 0 AND 100),
  completed_count integer NOT NULL DEFAULT 0 CHECK (completed_count>=0), cancelled_count integer NOT NULL DEFAULT 0 CHECK (cancelled_count>=0),
  dispute_count integer NOT NULL DEFAULT 0 CHECK (dispute_count>=0), average_completion_seconds integer NOT NULL DEFAULT 0 CHECK (average_completion_seconds>=0),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
)$ddl$;
    EXECUTE $ddl$CREATE TABLE IF NOT EXISTS public.p2p_beneficiary_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  beneficiary_id uuid NOT NULL REFERENCES public.p2p_beneficiaries(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('bank_transfer','multicaixa_express','unitel_money','afrimoney','paypay')),
  account_identifier text NOT NULL, account_holder text NOT NULL, currency char(3) NOT NULL DEFAULT 'AOA',
  instructions text, max_amount numeric(15,2) NOT NULL DEFAULT 0 CHECK (max_amount>=0), active boolean NOT NULL DEFAULT false,
  verified_at timestamptz, verified_by uuid REFERENCES public.users(id), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(beneficiary_id,channel,account_identifier)
)$ddl$;
    EXECUTE $ddl$CREATE TABLE IF NOT EXISTS public.p2p_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), buyer_id uuid NOT NULL REFERENCES public.users(id), pre_order_id uuid REFERENCES public.pre_orders(id),
  payment_intent_id uuid REFERENCES public.payment_intents(id), beneficiary_id uuid REFERENCES public.p2p_beneficiaries(id),
  beneficiary_account_id uuid REFERENCES public.p2p_beneficiary_accounts(id), amount numeric(15,2) NOT NULL CHECK (amount>0), currency char(3) NOT NULL DEFAULT 'AOA',
  payment_channel text NOT NULL CHECK (payment_channel IN ('bank_transfer','multicaixa_express','unitel_money','afrimoney','paypay')),
  status text NOT NULL DEFAULT 'created' CHECK (status IN ('created','matching','offered','accepted','payment_pending','payment_submitted','payment_detected','under_review','completed','expired','cancelled','rejected','disputed','refunded')),
  transfer_reference text, payer_note text, beneficiary_note text, expires_at timestamptz NOT NULL, accepted_at timestamptz, submitted_at timestamptz,
  completed_at timestamptz, cancelled_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
)$ddl$;
    EXECUTE $ddl$CREATE UNIQUE INDEX IF NOT EXISTS ux_p2p_order_payment_intent ON public.p2p_orders(payment_intent_id) WHERE payment_intent_id IS NOT NULL$ddl$;
    EXECUTE $ddl$CREATE INDEX IF NOT EXISTS ix_p2p_orders_buyer_status ON public.p2p_orders(buyer_id,status)$ddl$;
    EXECUTE $ddl$CREATE INDEX IF NOT EXISTS ix_p2p_orders_beneficiary_status ON public.p2p_orders(beneficiary_id,status)$ddl$;
    EXECUTE $ddl$CREATE TABLE IF NOT EXISTS public.p2p_matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), p2p_order_id uuid NOT NULL REFERENCES public.p2p_orders(id) ON DELETE CASCADE,
  beneficiary_id uuid NOT NULL REFERENCES public.p2p_beneficiaries(id) ON DELETE RESTRICT, score numeric(8,3) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'offered' CHECK (status IN ('offered','accepted','rejected','expired','cancelled')),
  offered_at timestamptz NOT NULL DEFAULT now(), responded_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(p2p_order_id,beneficiary_id)
)$ddl$;
    EXECUTE $ddl$CREATE TABLE IF NOT EXISTS public.p2p_transaction_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), p2p_order_id uuid NOT NULL REFERENCES public.p2p_orders(id) ON DELETE CASCADE,
  event_type text NOT NULL, from_status text, to_status text, actor_id uuid REFERENCES public.users(id), metadata jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now()
)$ddl$;
    EXECUTE $ddl$CREATE TABLE IF NOT EXISTS public.p2p_disputes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), p2p_order_id uuid NOT NULL REFERENCES public.p2p_orders(id) ON DELETE RESTRICT,
  opened_by uuid NOT NULL REFERENCES public.users(id), reason text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','under_review','resolved_buyer','resolved_beneficiary','cancelled')),
  resolution_note text, resolved_by uuid REFERENCES public.users(id), resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
)$ddl$;
    EXECUTE $ddl$CREATE UNIQUE INDEX IF NOT EXISTS ux_p2p_open_dispute ON public.p2p_disputes(p2p_order_id) WHERE status IN ('open','under_review')$ddl$;
    EXECUTE $ddl$CREATE TABLE IF NOT EXISTS public.p2p_limits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), beneficiary_id uuid NOT NULL UNIQUE REFERENCES public.p2p_beneficiaries(id) ON DELETE CASCADE,
  per_transaction numeric(15,2) NOT NULL DEFAULT 0 CHECK (per_transaction>=0), daily numeric(15,2) NOT NULL DEFAULT 0 CHECK (daily>=0),
  monthly numeric(15,2) NOT NULL DEFAULT 0 CHECK (monthly>=0), simultaneous integer NOT NULL DEFAULT 3 CHECK (simultaneous BETWEEN 1 AND 100),
  updated_by uuid REFERENCES public.users(id), updated_at timestamptz NOT NULL DEFAULT now()
)$ddl$;
    EXECUTE $ddl$CREATE TABLE IF NOT EXISTS public.p2p_reputation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), beneficiary_id uuid NOT NULL UNIQUE REFERENCES public.p2p_beneficiaries(id) ON DELETE CASCADE,
  score numeric(5,2) NOT NULL DEFAULT 0 CHECK (score BETWEEN 0 AND 100), completed_count integer NOT NULL DEFAULT 0 CHECK (completed_count>=0),
  cancelled_count integer NOT NULL DEFAULT 0 CHECK (cancelled_count>=0), dispute_count integer NOT NULL DEFAULT 0 CHECK (dispute_count>=0),
  avg_completion_seconds integer NOT NULL DEFAULT 0 CHECK (avg_completion_seconds>=0), updated_at timestamptz NOT NULL DEFAULT now()
)$ddl$;
    EXECUTE $ddl$CREATE TABLE IF NOT EXISTS public.p2p_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), p2p_order_id uuid REFERENCES public.p2p_orders(id) ON DELETE SET NULL,
  beneficiary_id uuid REFERENCES public.p2p_beneficiaries(id) ON DELETE SET NULL, actor_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  action text NOT NULL, metadata jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now()
)$ddl$;
    EXECUTE $ddl$ALTER TABLE public.p2p_beneficiary_applications ENABLE ROW LEVEL SECURITY$ddl$;
    EXECUTE $ddl$ALTER TABLE public.p2p_beneficiaries ENABLE ROW LEVEL SECURITY$ddl$;
    EXECUTE $ddl$ALTER TABLE public.p2p_beneficiary_accounts ENABLE ROW LEVEL SECURITY$ddl$;
    EXECUTE $ddl$ALTER TABLE public.p2p_orders ENABLE ROW LEVEL SECURITY$ddl$;
    EXECUTE $ddl$ALTER TABLE public.p2p_matches ENABLE ROW LEVEL SECURITY$ddl$;
    EXECUTE $ddl$ALTER TABLE public.p2p_transaction_events ENABLE ROW LEVEL SECURITY$ddl$;
    EXECUTE $ddl$ALTER TABLE public.p2p_disputes ENABLE ROW LEVEL SECURITY$ddl$;
    EXECUTE $ddl$ALTER TABLE public.p2p_limits ENABLE ROW LEVEL SECURITY$ddl$;
    EXECUTE $ddl$ALTER TABLE public.p2p_reputation ENABLE ROW LEVEL SECURITY$ddl$;
    EXECUTE $ddl$ALTER TABLE public.p2p_audit_logs ENABLE ROW LEVEL SECURITY$ddl$;
    EXECUTE $ddl$GRANT SELECT ON public.p2p_beneficiary_applications, public.p2p_beneficiaries, public.p2p_beneficiary_accounts, public.p2p_orders, public.p2p_matches, public.p2p_transaction_events, public.p2p_disputes, public.p2p_limits, public.p2p_reputation TO authenticated$ddl$;
    EXECUTE $ddl$DROP POLICY IF EXISTS "P2P candidates manage own applications" ON public.p2p_beneficiary_applications$ddl$;
    EXECUTE $ddl$CREATE POLICY "P2P candidates manage own applications" ON public.p2p_beneficiary_applications FOR SELECT TO authenticated USING ((SELECT auth.uid())=user_id OR public.is_root_admin((SELECT auth.uid())) OR public.has_role((SELECT auth.uid()),'admin'::public.app_role))$ddl$;
    EXECUTE $ddl$DROP POLICY IF EXISTS "P2P beneficiaries view own or admin" ON public.p2p_beneficiaries$ddl$;
    EXECUTE $ddl$CREATE POLICY "P2P beneficiaries view own or admin" ON public.p2p_beneficiaries FOR SELECT TO authenticated USING ((SELECT auth.uid())=user_id OR public.is_root_admin((SELECT auth.uid())) OR public.has_role((SELECT auth.uid()),'admin'::public.app_role))$ddl$;
    EXECUTE $ddl$DROP POLICY IF EXISTS "P2P accounts view owner or admin" ON public.p2p_beneficiary_accounts$ddl$;
    EXECUTE $ddl$DROP POLICY IF EXISTS "P2P accounts view owner buyer or admin" ON public.p2p_beneficiary_accounts$ddl$;
    EXECUTE $ddl$CREATE POLICY "P2P accounts view owner buyer or admin" ON public.p2p_beneficiary_accounts FOR SELECT TO authenticated USING (
  EXISTS(SELECT 1 FROM public.p2p_beneficiaries b WHERE b.id=p2p_beneficiary_accounts.beneficiary_id AND (b.user_id=(SELECT auth.uid()) OR public.is_root_admin((SELECT auth.uid())) OR public.has_role((SELECT auth.uid()),'admin'::public.app_role)))
  OR EXISTS(SELECT 1 FROM public.p2p_orders o WHERE o.beneficiary_account_id=p2p_beneficiary_accounts.id AND o.buyer_id=(SELECT auth.uid()))
)$ddl$;
    EXECUTE $ddl$DROP POLICY IF EXISTS "P2P orders view participants or admin" ON public.p2p_orders$ddl$;
    EXECUTE $ddl$CREATE POLICY "P2P orders view participants or admin" ON public.p2p_orders FOR SELECT TO authenticated USING (
  p2p_orders.buyer_id=(SELECT auth.uid())
  OR EXISTS(SELECT 1 FROM public.p2p_beneficiaries b WHERE b.id=p2p_orders.beneficiary_id AND b.user_id=(SELECT auth.uid()))
  OR EXISTS(SELECT 1 FROM public.p2p_matches m JOIN public.p2p_beneficiaries b ON b.id=m.beneficiary_id WHERE m.p2p_order_id=p2p_orders.id AND b.user_id=(SELECT auth.uid()))
  OR public.is_root_admin((SELECT auth.uid())) OR public.has_role((SELECT auth.uid()),'admin'::public.app_role)
)$ddl$;
    EXECUTE $ddl$DROP POLICY IF EXISTS "P2P matches view participant or admin" ON public.p2p_matches$ddl$;
    EXECUTE $ddl$CREATE POLICY "P2P matches view participant or admin" ON public.p2p_matches FOR SELECT TO authenticated USING (
  EXISTS(SELECT 1 FROM public.p2p_orders o WHERE o.id=p2p_matches.p2p_order_id AND (o.buyer_id=(SELECT auth.uid()) OR public.is_root_admin((SELECT auth.uid())) OR public.has_role((SELECT auth.uid()),'admin'::public.app_role)))
  OR EXISTS(SELECT 1 FROM public.p2p_beneficiaries b WHERE b.id=p2p_matches.beneficiary_id AND b.user_id=(SELECT auth.uid()))
)$ddl$;
    EXECUTE $ddl$DROP POLICY IF EXISTS "P2P events view participant or admin" ON public.p2p_transaction_events$ddl$;
    EXECUTE $ddl$CREATE POLICY "P2P events view participant or admin" ON public.p2p_transaction_events FOR SELECT TO authenticated USING (
  EXISTS(SELECT 1 FROM public.p2p_orders o WHERE o.id=p2p_order_id AND (o.buyer_id=(SELECT auth.uid()) OR EXISTS(SELECT 1 FROM public.p2p_beneficiaries b WHERE b.id=o.beneficiary_id AND b.user_id=(SELECT auth.uid())) OR public.is_root_admin((SELECT auth.uid())) OR public.has_role((SELECT auth.uid()),'admin'::public.app_role)))
)$ddl$;
    EXECUTE $ddl$DROP POLICY IF EXISTS "P2P disputes view participants or admin" ON public.p2p_disputes$ddl$;
    EXECUTE $ddl$CREATE POLICY "P2P disputes view participants or admin" ON public.p2p_disputes FOR SELECT TO authenticated USING (
  opened_by=(SELECT auth.uid())
  OR EXISTS(SELECT 1 FROM public.p2p_orders o WHERE o.id=p2p_order_id AND (o.buyer_id=(SELECT auth.uid()) OR EXISTS(SELECT 1 FROM public.p2p_beneficiaries b WHERE b.id=o.beneficiary_id AND b.user_id=(SELECT auth.uid()))))
  OR public.is_root_admin((SELECT auth.uid())) OR public.has_role((SELECT auth.uid()),'admin'::public.app_role)
)$ddl$;
    EXECUTE $ddl$DROP POLICY IF EXISTS "P2P reputation view authenticated" ON public.p2p_reputation$ddl$;
    EXECUTE $ddl$CREATE POLICY "P2P reputation view authenticated" ON public.p2p_reputation FOR SELECT TO authenticated USING (true)$ddl$;
    EXECUTE $ddl$DROP POLICY IF EXISTS "P2P limits owner or admin" ON public.p2p_limits$ddl$;
    EXECUTE $ddl$CREATE POLICY "P2P limits owner or admin" ON public.p2p_limits FOR SELECT TO authenticated USING (
  EXISTS(SELECT 1 FROM public.p2p_beneficiaries b WHERE b.id=beneficiary_id AND (b.user_id=(SELECT auth.uid()) OR public.is_root_admin((SELECT auth.uid())) OR public.has_role((SELECT auth.uid()),'admin'::public.app_role)))
)$ddl$;
    EXECUTE $ddl$DROP POLICY IF EXISTS "P2P audit view admin" ON public.p2p_audit_logs$ddl$;
    EXECUTE $ddl$CREATE POLICY "P2P audit view admin" ON public.p2p_audit_logs FOR SELECT TO authenticated USING (public.is_root_admin((SELECT auth.uid())) OR public.has_role((SELECT auth.uid()),'admin'::public.app_role))$ddl$;
  END IF;
END;
$baseline$;
