-- QA-only clean-replay baseline for the P2P schema.
-- The original schema migration is archived under docs/qa/migration-archive;
-- this restores only its table definitions to the disposable replay lineage.
-- No client grants or permissive RLS policies are introduced here.

CREATE TABLE IF NOT EXISTS public.p2p_beneficiary_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','under_review','approved','rejected','suspended')),
  legal_name text NOT NULL,
  phone text,
  requested_channels text[] NOT NULL DEFAULT '{}',
  notes text,
  reviewed_by uuid REFERENCES public.users(id),
  reviewed_at timestamptz,
  rejection_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_p2p_application_active
  ON public.p2p_beneficiary_applications(user_id)
  WHERE status IN ('pending','under_review');

CREATE TABLE IF NOT EXISTS public.p2p_beneficiaries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES public.users(id) ON DELETE RESTRICT,
  application_id uuid REFERENCES public.p2p_beneficiary_applications(id),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','active','paused','suspended','revoked','banned')),
  verified_at timestamptz,
  verified_by uuid REFERENCES public.users(id),
  approved_at timestamptz,
  approved_by uuid REFERENCES public.users(id),
  daily_limit numeric(15,2) NOT NULL DEFAULT 0 CHECK (daily_limit >= 0),
  monthly_limit numeric(15,2) NOT NULL DEFAULT 0 CHECK (monthly_limit >= 0),
  per_transaction_limit numeric(15,2) NOT NULL DEFAULT 0 CHECK (per_transaction_limit >= 0),
  simultaneous_limit integer NOT NULL DEFAULT 3 CHECK (simultaneous_limit BETWEEN 1 AND 100),
  availability_status text NOT NULL DEFAULT 'offline'
    CHECK (availability_status IN ('online','busy','offline')),
  completion_rate numeric(5,2) NOT NULL DEFAULT 0 CHECK (completion_rate BETWEEN 0 AND 100),
  completed_count integer NOT NULL DEFAULT 0 CHECK (completed_count >= 0),
  cancelled_count integer NOT NULL DEFAULT 0 CHECK (cancelled_count >= 0),
  dispute_count integer NOT NULL DEFAULT 0 CHECK (dispute_count >= 0),
  average_completion_seconds integer NOT NULL DEFAULT 0 CHECK (average_completion_seconds >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.p2p_beneficiary_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  beneficiary_id uuid NOT NULL REFERENCES public.p2p_beneficiaries(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('bank_transfer','multicaixa_express','unitel_money','afrimoney','paypay')),
  account_identifier text NOT NULL,
  account_holder text NOT NULL,
  currency char(3) NOT NULL DEFAULT 'AOA',
  instructions text,
  max_amount numeric(15,2) NOT NULL DEFAULT 0 CHECK (max_amount >= 0),
  active boolean NOT NULL DEFAULT false,
  verified_at timestamptz,
  verified_by uuid REFERENCES public.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (beneficiary_id,channel,account_identifier)
);

CREATE TABLE IF NOT EXISTS public.p2p_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  buyer_id uuid NOT NULL REFERENCES public.users(id),
  pre_order_id uuid REFERENCES public.pre_orders(id),
  payment_intent_id uuid REFERENCES public.payment_intents(id),
  beneficiary_id uuid REFERENCES public.p2p_beneficiaries(id),
  beneficiary_account_id uuid REFERENCES public.p2p_beneficiary_accounts(id),
  amount numeric(15,2) NOT NULL CHECK (amount > 0),
  currency char(3) NOT NULL DEFAULT 'AOA',
  payment_channel text NOT NULL CHECK (payment_channel IN ('bank_transfer','multicaixa_express','unitel_money','afrimoney','paypay')),
  status text NOT NULL DEFAULT 'created'
    CHECK (status IN ('created','matching','offered','accepted','payment_pending','payment_submitted','payment_detected','under_review','completed','expired','cancelled','rejected','disputed','refunded')),
  transfer_reference text,
  payer_note text,
  beneficiary_note text,
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  submitted_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_p2p_order_payment_intent
  ON public.p2p_orders(payment_intent_id) WHERE payment_intent_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_p2p_orders_buyer_status ON public.p2p_orders(buyer_id,status);
CREATE INDEX IF NOT EXISTS ix_p2p_orders_beneficiary_status ON public.p2p_orders(beneficiary_id,status);

CREATE TABLE IF NOT EXISTS public.p2p_matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  p2p_order_id uuid NOT NULL REFERENCES public.p2p_orders(id) ON DELETE CASCADE,
  beneficiary_id uuid NOT NULL REFERENCES public.p2p_beneficiaries(id) ON DELETE RESTRICT,
  score numeric(8,3) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'offered' CHECK (status IN ('offered','accepted','rejected','expired','cancelled')),
  offered_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (p2p_order_id,beneficiary_id)
);

CREATE TABLE IF NOT EXISTS public.p2p_transaction_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  p2p_order_id uuid NOT NULL REFERENCES public.p2p_orders(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  from_status text,
  to_status text,
  actor_id uuid REFERENCES public.users(id),
  metadata jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.p2p_disputes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  p2p_order_id uuid NOT NULL REFERENCES public.p2p_orders(id) ON DELETE RESTRICT,
  opened_by uuid NOT NULL REFERENCES public.users(id),
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open','under_review','resolved_buyer','resolved_beneficiary','cancelled')),
  resolution_note text,
  resolved_by uuid REFERENCES public.users(id),
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_p2p_open_dispute
  ON public.p2p_disputes(p2p_order_id) WHERE status IN ('open','under_review');

CREATE TABLE IF NOT EXISTS public.p2p_limits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  beneficiary_id uuid NOT NULL UNIQUE REFERENCES public.p2p_beneficiaries(id) ON DELETE CASCADE,
  per_transaction numeric(15,2) NOT NULL DEFAULT 0 CHECK (per_transaction >= 0),
  daily numeric(15,2) NOT NULL DEFAULT 0 CHECK (daily >= 0),
  monthly numeric(15,2) NOT NULL DEFAULT 0 CHECK (monthly >= 0),
  simultaneous integer NOT NULL DEFAULT 3 CHECK (simultaneous BETWEEN 1 AND 100),
  updated_by uuid REFERENCES public.users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.p2p_reputation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  beneficiary_id uuid NOT NULL UNIQUE REFERENCES public.p2p_beneficiaries(id) ON DELETE CASCADE,
  score numeric(5,2) NOT NULL DEFAULT 0 CHECK (score BETWEEN 0 AND 100),
  completed_count integer NOT NULL DEFAULT 0 CHECK (completed_count >= 0),
  cancelled_count integer NOT NULL DEFAULT 0 CHECK (cancelled_count >= 0),
  dispute_count integer NOT NULL DEFAULT 0 CHECK (dispute_count >= 0),
  avg_completion_seconds integer NOT NULL DEFAULT 0 CHECK (avg_completion_seconds >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.p2p_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  p2p_order_id uuid REFERENCES public.p2p_orders(id) ON DELETE SET NULL,
  beneficiary_id uuid REFERENCES public.p2p_beneficiaries(id) ON DELETE SET NULL,
  actor_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  action text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.p2p_beneficiary_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.p2p_beneficiaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.p2p_beneficiary_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.p2p_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.p2p_matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.p2p_transaction_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.p2p_disputes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.p2p_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.p2p_reputation ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.p2p_audit_logs ENABLE ROW LEVEL SECURITY;
