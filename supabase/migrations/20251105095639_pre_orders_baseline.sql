-- The production pre_orders table predates the committed migration chain.
-- This idempotent baseline restores its original columns on a clean local reset.
-- Later migrations add reservation, payment and cart columns; soft-delete columns are part of the verified base shape.
begin;

create table if not exists public.pre_orders (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  quantity integer not null,
  location varchar not null,
  status varchar not null default 'pending',
  stock_reserved boolean not null default false,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  destination_lat double precision,
  destination_lng double precision,
  -- Soft-delete fields used by the administrative trash lifecycle.
  deleted_at timestamptz,
  deleted_until timestamptz,
  deleted_by uuid,
  deletion_reason text
);

comment on table public.pre_orders is
  'Marketplace pre-orders. Base columns are created before the historical RLS migration; later migrations extend the lifecycle.';

commit;
