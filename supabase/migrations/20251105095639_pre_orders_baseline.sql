-- Reconstruct production tables that predate the committed migration chain.
-- This baseline must run before 20251105095640, which enables RLS on orders.
-- Columns and constraints were checked against the production catalog (read-only).
-- Later migrations remain responsible for extending both lifecycle schemas.

begin;

create table if not exists public.pre_orders (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  quantity integer not null,
  location varchar not null,
  status varchar not null default 'pending',
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  destination_lat double precision,
  destination_lng double precision
);

comment on table public.pre_orders is
  'Marketplace pre-orders. Base columns are created before historical RLS and lifecycle migrations.';

-- Restore optional columns referenced by later historical migrations.
-- Production already has these fields; IF NOT EXISTS keeps this baseline safe
-- when the schema is replayed or reconciled against an existing installation.
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS load_capacity_kg numeric;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS unit text NOT NULL DEFAULT 'kg';

ALTER TABLE public.pre_orders
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_until timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by uuid,
  ADD COLUMN IF NOT EXISTS deletion_reason text,
  -- Historical lifecycle RPCs still reference this field. The later
  -- remove-expiration migration clears it and prevents future expiry.
  ADD COLUMN IF NOT EXISTS reservation_expires_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_pre_orders_trash_retention
  ON public.pre_orders (deleted_until)
  WHERE deleted_at IS NOT NULL;

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  pre_order_id uuid,
  product_id uuid not null,
  user_id uuid not null,
  quantity integer not null,
  location varchar not null,
  total_price numeric not null,
  transport_fee numeric default 0,
  status varchar not null default 'pending',
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  payment_status text not null default 'unpaid',
  paid_at timestamptz,
  paid_amount numeric not null default 0,
  delivery_lat double precision,
  delivery_lng double precision,
  constraint orders_pre_order_id_fkey
    foreign key (pre_order_id) references public.pre_orders(id) on delete set null,
  constraint orders_product_id_fkey
    foreign key (product_id) references public.products(id) on delete cascade,
  constraint orders_user_id_fkey
    foreign key (user_id) references public.users(id) on delete cascade,
  constraint orders_quantity_check check (quantity > 0),
  constraint orders_paid_amount_check check (paid_amount >= 0),
  constraint orders_payment_status_check
    check (payment_status = any (array['unpaid','pending','paid','partially_refunded','refunded','failed','cancelled']::text[])),
  constraint orders_delivery_lat_chk
    check (delivery_lat is null or (delivery_lat >= -90 and delivery_lat <= 90)),
  constraint orders_delivery_lng_chk
    check (delivery_lng is null or (delivery_lng >= -180 and delivery_lng <= 180))
);

create index if not exists idx_orders_product_id on public.orders(product_id);
create index if not exists idx_orders_user_id on public.orders(user_id);
create index if not exists idx_orders_payment_status on public.orders(payment_status);

comment on table public.orders is
  'Marketplace orders. Base schema reconstructed from the production catalog for clean migration replay.';

commit;

-- Reservation state consumed by the marketplace lifecycle.
ALTER TABLE public.pre_orders
  ADD COLUMN IF NOT EXISTS stock_reserved boolean NOT NULL DEFAULT false;
