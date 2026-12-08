-- Restore the base allocation ledger before the marketplace release lifecycle.
-- Later migrations extend this table with platform-fee and reconciliation rules.
CREATE TABLE IF NOT EXISTS public.payment_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_intent_id uuid NOT NULL
    REFERENCES public.payment_intents(id),
  order_id uuid REFERENCES public.orders(id),
  recipient_user_id uuid REFERENCES public.users(id),
  allocation_type text NOT NULL
    CHECK (allocation_type IN ('seller', 'driver', 'agent', 'platform_fee', 'refund_reserve', 'other')),
  amount numeric(15,2) NOT NULL CHECK (amount > 0),
  currency char(3) NOT NULL DEFAULT 'AOA',
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'blocked', 'available', 'paid', 'cancelled', 'refunded')),
  wallet_transaction_id uuid,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  released_at timestamptz,
  UNIQUE (payment_intent_id, recipient_user_id, allocation_type)
);

CREATE INDEX IF NOT EXISTS idx_payment_allocations_intent
  ON public.payment_allocations (payment_intent_id);
CREATE INDEX IF NOT EXISTS idx_payment_allocations_recipient_status
  ON public.payment_allocations (recipient_user_id, status, created_at DESC);
