-- Production orders table predates the committed migration chain.
-- Recreate its verified base shape before the historical RLS migration.
-- Later migrations may add constraints/indexes; all base DDL is idempotent.

begin;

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
