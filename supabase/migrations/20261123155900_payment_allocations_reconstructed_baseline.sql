-- Reconstructed baseline for persisted marketplace payment allocations.
--
-- Recovery provenance:
-- The linked Supabase catalog and supplied schema snapshot contain
-- public.payment_allocations, and 20261123160000 alters it and creates payout
-- triggers without creating the table. This baseline is reconstructed from
-- the live catalog. It defines no seed rows and does not touch payment data.

CREATE TABLE IF NOT EXISTS public.payment_allocations (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  payment_intent_id uuid NOT NULL,
  order_id uuid,
  recipient_user_id uuid,
  allocation_type text NOT NULL,
  amount numeric NOT NULL,
  currency character(3) NOT NULL DEFAULT 'AOA',
  status text NOT NULL DEFAULT 'pending',
  wallet_transaction_id uuid,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  released_at timestamptz,
  CONSTRAINT payment_allocations_pkey PRIMARY KEY (id),
  CONSTRAINT payment_allocations_payment_intent_id_fkey
    FOREIGN KEY (payment_intent_id) REFERENCES public.payment_intents(id) ON DELETE RESTRICT,
  CONSTRAINT payment_allocations_order_id_fkey
    FOREIGN KEY (order_id) REFERENCES public.orders(id) ON DELETE RESTRICT,
  CONSTRAINT payment_allocations_recipient_user_id_fkey
    FOREIGN KEY (recipient_user_id) REFERENCES public.users(id) ON DELETE RESTRICT,
  CONSTRAINT payment_allocations_wallet_transaction_id_fkey
    FOREIGN KEY (wallet_transaction_id) REFERENCES public.transactions(id),
  CONSTRAINT payment_allocations_allocation_type_check
    CHECK (allocation_type IN ('seller','driver','agent','platform_fee','refund_reserve','other')),
  CONSTRAINT payment_allocations_amount_check CHECK (amount > 0),
  CONSTRAINT payment_allocations_currency_check CHECK (currency::text = upper(currency::text)),
  CONSTRAINT payment_allocations_status_check
    CHECK (status IN ('pending','blocked','available','paid','cancelled','refunded')),
  CONSTRAINT payment_allocations_recipient_type_check
    CHECK (
      (allocation_type = 'platform_fee' AND recipient_user_id IS NULL)
      OR (allocation_type <> 'platform_fee' AND recipient_user_id IS NOT NULL)
    ),
  CONSTRAINT payment_allocations_payment_intent_id_recipient_user_id_all_key
    UNIQUE (payment_intent_id, recipient_user_id, allocation_type)
);

CREATE INDEX IF NOT EXISTS idx_payment_allocations_recipient
  ON public.payment_allocations(recipient_user_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payment_allocations_payment
  ON public.payment_allocations(payment_intent_id);

ALTER TABLE public.payment_allocations ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.payment_allocations TO authenticated;

DROP POLICY IF EXISTS payment_allocations_select_own ON public.payment_allocations;
CREATE POLICY payment_allocations_select_own
ON public.payment_allocations
FOR SELECT TO authenticated
USING (recipient_user_id = auth.uid());
