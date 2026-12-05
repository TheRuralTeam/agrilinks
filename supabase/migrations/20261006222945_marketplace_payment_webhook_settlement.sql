-- Restore the persisted allocation ledger used by marketplace settlement.
-- Payment intents distinguish wallet top-ups from marketplace order payments.
ALTER TABLE public.payment_intents
  ADD COLUMN IF NOT EXISTS purpose text NOT NULL DEFAULT 'order_payment';

-- The production project already contains this table; this migration fills the
-- missing clean-install baseline before payout and reconciliation migrations.
CREATE TABLE IF NOT EXISTS public.payment_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_intent_id uuid NOT NULL
    REFERENCES public.payment_intents(id) ON DELETE RESTRICT,
  order_id uuid
    REFERENCES public.orders(id) ON DELETE RESTRICT,
  recipient_user_id uuid
    REFERENCES public.users(id) ON DELETE RESTRICT,
  allocation_type text NOT NULL
    CHECK (allocation_type IN ('seller', 'driver', 'agent', 'platform_fee', 'refund_reserve', 'other')),
  amount numeric NOT NULL CHECK (amount > 0),
  currency char(3) NOT NULL DEFAULT 'AOA'
    CHECK (currency = upper(currency)),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'blocked', 'available', 'paid', 'cancelled', 'refunded')),
  wallet_transaction_id uuid
    REFERENCES public.transactions(id),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  released_at timestamptz,
  CONSTRAINT payment_allocations_recipient_type_check
    CHECK (
      (allocation_type = 'platform_fee' AND recipient_user_id IS NULL)
      OR (allocation_type <> 'platform_fee' AND recipient_user_id IS NOT NULL)
    ),
  CONSTRAINT payment_allocations_payment_intent_id_recipient_user_id_all_key
    UNIQUE (payment_intent_id, recipient_user_id, allocation_type)
);

CREATE INDEX IF NOT EXISTS idx_payment_allocations_payment
  ON public.payment_allocations (payment_intent_id);
CREATE INDEX IF NOT EXISTS idx_payment_allocations_recipient
  ON public.payment_allocations (recipient_user_id, status, created_at DESC);

ALTER TABLE public.payment_allocations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.payment_allocations FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.payment_allocations TO authenticated;
GRANT ALL ON TABLE public.payment_allocations TO service_role;
