-- Extend PSP payment intents for non-wallet marketplace and manual-recipient flows.
-- These fields are consumed by the authorized-recipient checkout and freight
-- negotiation migrations; wallet_id must be nullable for payments collected
-- outside the internal wallet.
ALTER TABLE public.payment_intents
  ALTER COLUMN wallet_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS purpose text,
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS provider_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS refunded_amount numeric(15,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS succeeded_at timestamptz;

ALTER TABLE public.payment_intents
  DROP CONSTRAINT IF EXISTS payment_intents_refunded_amount_check,
  ADD CONSTRAINT payment_intents_refunded_amount_check
    CHECK (refunded_amount >= 0 AND refunded_amount <= amount);
