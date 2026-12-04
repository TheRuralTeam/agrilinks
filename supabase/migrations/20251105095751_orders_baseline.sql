-- Reproducible base definition for the legacy orders table.
-- The historical 20251105095752 migration enables RLS on this table.
-- Production schema was inspected read-only on 2026-12-04; no production data is touched.
CREATE TABLE IF NOT EXISTS public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pre_order_id uuid,
  product_id uuid NOT NULL,
  user_id uuid NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  location varchar NOT NULL,
  total_price numeric NOT NULL,
  transport_fee numeric DEFAULT 0,
  status varchar NOT NULL DEFAULT 'pending',
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  payment_status text NOT NULL DEFAULT 'unpaid'
    CHECK (payment_status IN ('unpaid', 'pending', 'paid', 'partially_refunded', 'refunded', 'failed', 'cancelled')),
  paid_at timestamptz,
  paid_amount numeric NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  delivery_lat double precision CHECK (delivery_lat IS NULL OR delivery_lat BETWEEN -90 AND 90),
  delivery_lng double precision CHECK (delivery_lng IS NULL OR delivery_lng BETWEEN -180 AND 180),
  CONSTRAINT orders_product_id_fkey
    FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE CASCADE,
  CONSTRAINT orders_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE,
  CONSTRAINT orders_pre_order_id_fkey
    FOREIGN KEY (pre_order_id) REFERENCES public.pre_orders(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_orders_payment_status ON public.orders(payment_status);
CREATE INDEX IF NOT EXISTS idx_orders_product_id ON public.orders(product_id);
CREATE INDEX IF NOT EXISTS idx_orders_user_id ON public.orders(user_id);

COMMENT ON TABLE public.orders IS
  'Legacy commercial order projection. Payment and freight state are managed independently.';
