-- Preserve marketplace and freight audit history when products or related records are removed.
-- Forward-only repair: do not rewrite or repair the historical migration ledger.

-- Complete the pre-order trash metadata contract. The legacy baseline only
-- restored deleted_at/deleted_until although admin_remove_pre_order and the
-- admin trash UI also use deleted_by/deletion_reason.
alter table public.pre_orders
  add column if not exists deleted_by uuid,
  add column if not exists deletion_reason text;

do $pre_order_trash_fk$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.pre_orders'::regclass
      and conname = 'pre_orders_deleted_by_fkey'
  ) then
    alter table public.pre_orders
      add constraint pre_orders_deleted_by_fkey
      foreign key (deleted_by) references public.users(id) on delete set null;
  end if;
end;
$pre_order_trash_fk$;

create index if not exists idx_pre_orders_deleted_until
  on public.pre_orders (deleted_until)
  where deleted_at is not null;

create or replace function public.prevent_product_delete_with_marketplace_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if exists (select 1 from public.pre_orders po where po.product_id = old.id)
     or exists (select 1 from public.orders o where o.product_id = old.id)
     or exists (select 1 from public.freight_loads fl where fl.product_id = old.id) then
    raise exception 'PRODUCT_HAS_MARKETPLACE_HISTORY_USE_ARCHIVE'
      using errcode = '23503';
  end if;
  return old;
end;
$function$;

drop trigger if exists trg_prevent_product_delete_with_marketplace_history on public.products;
create trigger trg_prevent_product_delete_with_marketplace_history
before delete on public.products
for each row execute function public.prevent_product_delete_with_marketplace_history();

create or replace function public.prevent_pre_order_delete_with_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if exists (select 1 from public.order_transaction_events e where e.pre_order_id = old.id)
     or exists (select 1 from public.freight_loads fl where fl.pre_order_id = old.id)
     or exists (select 1 from public.payment_intents pi where pi.pre_order_id = old.id)
     or exists (select 1 from public.commissions c where c.pre_order_id = old.id)
     or exists (select 1 from public.marketplace_payment_terms mpt where mpt.pre_order_id = old.id)
     or exists (select 1 from public.p2p_orders p2p where p2p.pre_order_id = old.id)
     or exists (select 1 from public.orders o where o.pre_order_id = old.id) then
    raise exception 'PRE_ORDER_HAS_AUDIT_HISTORY_USE_SOFT_DELETE'
      using errcode = '23503';
  end if;

  -- Retain the existing stock-restoration and active-delivery safeguards.
  if old.status in ('accepted', 'completed', 'concluida')
     or exists (
       select 1 from public.freight_loads fl
       where fl.pre_order_id = old.id
         and fl.status in ('accepted', 'in_transit', 'delivered')
     ) then
    raise exception 'An accepted or completed order with an active GPS delivery cannot be deleted'
      using errcode = '22023';
  end if;

  if old.stock_reserved then
    update public.products
    set quantity = quantity + old.quantity
    where id = old.product_id;
  end if;

  return old;
end;
$function$;

drop trigger if exists prepare_pre_order_for_deletion on public.pre_orders;
create trigger prepare_pre_order_for_deletion
before delete on public.pre_orders
for each row execute function public.prevent_pre_order_delete_with_history();

create or replace function public.prevent_order_delete_with_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if exists (select 1 from public.order_transaction_events e where e.order_id = old.id)
     or exists (select 1 from public.payment_intents pi where pi.order_id = old.id)
     or exists (select 1 from public.payment_allocations pa where pa.order_id = old.id)
     or exists (select 1 from public.payment_refunds pr where pr.order_id = old.id)
     or exists (select 1 from public.delivery_tracking dt where dt.order_id = old.id)
     or exists (select 1 from public.freight_loads fl where fl.order_id = old.id) then
    raise exception 'ORDER_HAS_AUDIT_OR_FINANCIAL_HISTORY'
      using errcode = '23503';
  end if;
  return old;
end;
$function$;

drop trigger if exists trg_prevent_order_delete_with_history on public.orders;
create trigger trg_prevent_order_delete_with_history
before delete on public.orders
for each row execute function public.prevent_order_delete_with_history();

create or replace function public.prevent_freight_load_delete_with_history()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if exists (select 1 from public.order_transaction_events e where e.freight_load_id = old.id)
     or exists (select 1 from public.freight_load_events e where e.freight_load_id = old.id)
     or exists (select 1 from public.freight_load_locations l where l.freight_load_id = old.id)
     or exists (select 1 from public.freight_load_location_history h where h.freight_load_id = old.id)
     or exists (select 1 from public.freight_tracking_locations l where l.freight_load_id = old.id)
     or exists (select 1 from public.freight_delivery_evidence e where e.freight_load_id = old.id)
     or exists (select 1 from public.freight_settlements s where s.freight_load_id = old.id) then
    raise exception 'FREIGHT_LOAD_HAS_AUDIT_OR_DELIVERY_HISTORY'
      using errcode = '23503';
  end if;
  return old;
end;
$function$;

drop trigger if exists trg_prevent_freight_load_delete_with_history on public.freight_loads;
create trigger trg_prevent_freight_load_delete_with_history
before delete on public.freight_loads
for each row execute function public.prevent_freight_load_delete_with_history();

-- Preserve the existing admin-only deletion flow for products that have never
-- participated in a marketplace order. Reject before deleting comments or likes.
create or replace function public.admin_delete_product(p_product_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'admin'::public.app_role) then
    raise exception 'Unauthorized: Only admins can delete products'
      using errcode = '42501';
  end if;

  if p_product_id is null then
    raise exception 'Product id is required' using errcode = '22023';
  end if;

  perform 1 from public.products p where p.id = p_product_id for update;
  if not found then
    return false;
  end if;

  if exists (select 1 from public.pre_orders po where po.product_id = p_product_id)
     or exists (select 1 from public.orders o where o.product_id = p_product_id)
     or exists (select 1 from public.freight_loads fl where fl.product_id = p_product_id) then
    raise exception 'PRODUCT_HAS_MARKETPLACE_HISTORY_USE_ARCHIVE'
      using errcode = '23503';
  end if;

  delete from public.comment_likes
  where comment_id in (select pc.id from public.product_comments pc where pc.product_id = p_product_id);
  delete from public.comment_replies
  where comment_id in (select pc.id from public.product_comments pc where pc.product_id = p_product_id);
  delete from public.product_comments where product_id = p_product_id;
  delete from public.product_likes where product_id = p_product_id;
  delete from public.delivery_tracking
  where order_id in (select o.id from public.orders o where o.product_id = p_product_id);

  delete from public.products where id = p_product_id;

  insert into public.audit_logs(event_type, action, user_id, details)
  values (
    'PRODUCT_DELETED',
    'PRODUCT_DELETED',
    auth.uid(),
    jsonb_build_object('deleted_product_id', p_product_id, 'deleted_at', now())
  );

  return true;
end;
$function$;

notify pgrst, 'reload schema';
