-- Keep the supplier's prior acceptance of a marketplace pre-order represented
-- consistently in newly generated freight loads across production and clean replay.
ALTER TABLE public.freight_loads
  ALTER COLUMN supplier_quote_approved SET DEFAULT TRUE;
