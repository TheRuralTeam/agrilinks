-- AgriLink unified commerce: verified purchase reviews and privacy-preserving share/ad analytics.
-- No raw IP addresses or device fingerprints are stored. Visitor tokens are random client-generated UUIDs.

-- The legacy ads catalogue existed in production but had no migration in the clean schema history.
-- Recreate its contract here so analytics and scheduled-display migrations are replayable.
create table if not exists public.agrilink_ads (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null,
  target_url text not null,
  image_urls text[] not null,
  status text not null default 'active',
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  rating_sum integer not null default 0,
  rating_count integer not null default 0,
  rating_average numeric not null default 0,
  advertiser_name text,
  constraint agrilink_ads_title_check check (char_length(btrim(title)) between 3 and 120),
  constraint agrilink_ads_description_check check (char_length(btrim(description)) between 10 and 3000),
  constraint agrilink_ads_target_url_check check (target_url ~* '^https?://'),
  constraint agrilink_ads_image_urls_check check (cardinality(image_urls) >= 3),
  constraint agrilink_ads_status_check check (status in ('draft','active','paused')),
  constraint agrilink_ads_rating_sum_check check (rating_sum >= 0),
  constraint agrilink_ads_rating_count_check check (rating_count >= 0),
  constraint agrilink_ads_rating_average_check check (rating_average between 0 and 5),
  constraint agrilink_ads_advertiser_name_length check (
    advertiser_name is null or (char_length(btrim(advertiser_name)) between 2 and 100)
  )
);

create index if not exists agrilink_ads_active_created_idx
  on public.agrilink_ads(created_at desc) where status = 'active';

alter table public.agrilink_ads enable row level security;
revoke all on public.agrilink_ads from public, anon, authenticated;
grant select on public.agrilink_ads to anon, authenticated;
grant insert, update, delete on public.agrilink_ads to authenticated;

drop policy if exists "Anyone can read active Agrilink ads" on public.agrilink_ads;
create policy "Anyone can read active Agrilink ads"
on public.agrilink_ads for select to public
using (is_agrilink_admin() or status = 'active');

drop policy if exists "Admins can create Agrilink ads" on public.agrilink_ads;
create policy "Admins can create Agrilink ads"
on public.agrilink_ads for insert to authenticated
with check (is_agrilink_admin() and created_by = (select auth.uid()));

drop policy if exists "Admins can update Agrilink ads" on public.agrilink_ads;
create policy "Admins can update Agrilink ads"
on public.agrilink_ads for update to authenticated
using (is_agrilink_admin())
with check (is_agrilink_admin());

drop policy if exists "Admins can delete Agrilink ads" on public.agrilink_ads;
create policy "Admins can delete Agrilink ads"
on public.agrilink_ads for delete to authenticated
using (is_agrilink_admin());

create table if not exists public.agrilink_ad_ratings (
  ad_id uuid not null references public.agrilink_ads(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (ad_id, user_id)
);

alter table public.agrilink_ad_ratings enable row level security;
revoke all on public.agrilink_ad_ratings from public, anon, authenticated;
grant select on public.agrilink_ad_ratings to authenticated;
drop policy if exists "Users can read their own Agrilink ad ratings" on public.agrilink_ad_ratings;
create policy "Users can read their own Agrilink ad ratings"
on public.agrilink_ad_ratings for select to authenticated
using (user_id = (select auth.uid()));

create table if not exists public.marketplace_purchase_reviews (
  id uuid primary key default gen_random_uuid(),
  pre_order_id uuid not null references public.pre_orders(id) on delete restrict,
  reviewer_id uuid not null references public.users(id) on delete restrict,
  supplier_id uuid not null references public.users(id) on delete restrict,
  driver_id uuid references public.users(id) on delete restrict,
  supplier_rating smallint not null check (supplier_rating between 0 and 5),
  driver_rating smallint check (driver_rating between 0 and 5),
  comment text check (comment is null or char_length(comment) <= 1200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (pre_order_id, reviewer_id),
  constraint driver_rating_requires_driver check (
    (driver_id is null and driver_rating is null) or
    (driver_id is not null and driver_rating is not null)
  )
);

create index if not exists marketplace_purchase_reviews_supplier_idx
  on public.marketplace_purchase_reviews (supplier_id, created_at desc);
create index if not exists marketplace_purchase_reviews_driver_idx
  on public.marketplace_purchase_reviews (driver_id, created_at desc)
  where driver_id is not null;

alter table public.marketplace_purchase_reviews enable row level security;
drop policy if exists marketplace_purchase_reviews_participant_read on public.marketplace_purchase_reviews;
create policy marketplace_purchase_reviews_participant_read
on public.marketplace_purchase_reviews for select to authenticated
using (
  reviewer_id = auth.uid()
  or supplier_id = auth.uid()
  or driver_id = auth.uid()
  or public.has_role(auth.uid(), 'admin'::public.app_role)
);

revoke insert, update, delete on public.marketplace_purchase_reviews from anon, authenticated;
grant select on public.marketplace_purchase_reviews to authenticated;

create or replace function public.submit_marketplace_purchase_review(
  p_pre_order_id uuid,
  p_supplier_rating smallint,
  p_driver_rating smallint default null,
  p_comment text default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_order public.pre_orders%rowtype;
  v_supplier uuid;
  v_driver uuid;
  v_review_id uuid;
begin
  if v_actor is null then
    raise exception 'AUTHENTICATION_REQUIRED' using errcode = '42501';
  end if;
  if p_pre_order_id is null or p_supplier_rating not between 0 and 5
     or (p_driver_rating is not null and p_driver_rating not between 0 and 5)
     or (p_comment is not null and char_length(p_comment) > 1200) then
    raise exception 'INVALID_REVIEW_INPUT' using errcode = '22023';
  end if;

  select po.* into v_order
  from public.pre_orders po
  where po.id = p_pre_order_id
  for update;
  if not found or v_order.user_id is distinct from v_actor then
    raise exception 'PURCHASE_REVIEW_NOT_ALLOWED' using errcode = '42501';
  end if;
  if v_order.status not in ('accepted', 'completed') or v_order.payment_status <> 'paid' then
    raise exception 'PAID_ACCEPTED_PURCHASE_REQUIRED' using errcode = '23514';
  end if;

  select p.user_id into v_supplier
  from public.products p
  where p.id = v_order.product_id;
  if v_supplier is null then
    raise exception 'PURCHASE_SUPPLIER_NOT_FOUND' using errcode = '23503';
  end if;

  select fl.driver_id into v_driver
  from public.freight_loads fl
  where fl.pre_order_id = v_order.id
    and fl.status = 'delivered'
    and fl.driver_delivery_confirmed_at is not null
    and fl.buyer_receipt_confirmed_at is not null
  order by fl.delivered_at desc nulls last
  limit 1;

  if v_driver is not null and p_driver_rating is null then
    raise exception 'DRIVER_RATING_REQUIRED' using errcode = '22023';
  end if;
  if v_driver is null and p_driver_rating is not null then
    raise exception 'NO_VERIFIED_DRIVER_FOR_PURCHASE' using errcode = '22023';
  end if;
  if v_driver is not null and not exists (
    select 1 from public.freight_delivery_evidence de
    join public.freight_loads fl on fl.id = de.freight_load_id
    where fl.pre_order_id = v_order.id and fl.driver_id = v_driver
  ) then
    raise exception 'DELIVERY_EVIDENCE_REQUIRED_FOR_DRIVER_REVIEW' using errcode = '23514';
  end if;

  insert into public.marketplace_purchase_reviews (
    pre_order_id, reviewer_id, supplier_id, driver_id,
    supplier_rating, driver_rating, comment
  ) values (
    v_order.id, v_actor, v_supplier, v_driver,
    p_supplier_rating, p_driver_rating, nullif(btrim(p_comment), '')
  )
  on conflict (pre_order_id, reviewer_id) do update
  set supplier_id = excluded.supplier_id,
      driver_id = excluded.driver_id,
      supplier_rating = excluded.supplier_rating,
      driver_rating = excluded.driver_rating,
      comment = excluded.comment,
      updated_at = now()
  returning id into v_review_id;

  return v_review_id;
end;
$function$;

revoke all on function public.submit_marketplace_purchase_review(uuid, smallint, smallint, text) from public, anon;
grant execute on function public.submit_marketplace_purchase_review(uuid, smallint, smallint, text) to authenticated;

create or replace function public.get_marketplace_reputation(p_user_id uuid)
returns table (
  supplier_average numeric,
  supplier_review_count bigint,
  driver_average numeric,
  driver_review_count bigint
)
language sql
stable
security definer
set search_path = ''
as $function$
  select
    (select round(avg(r.supplier_rating)::numeric, 2)
       from public.marketplace_purchase_reviews r where r.supplier_id = p_user_id),
    (select count(*) from public.marketplace_purchase_reviews r where r.supplier_id = p_user_id),
    (select round(avg(r.driver_rating)::numeric, 2)
       from public.marketplace_purchase_reviews r where r.driver_id = p_user_id),
    (select count(*) from public.marketplace_purchase_reviews r where r.driver_id = p_user_id);
$function$;
revoke all on function public.get_marketplace_reputation(uuid) from public, anon;
grant execute on function public.get_marketplace_reputation(uuid) to authenticated;

create table if not exists public.product_share_events (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  event_type text not null check (event_type in ('visit', 'click', 'conversion')),
  visitor_token uuid,
  actor_id uuid references public.users(id) on delete set null,
  pre_order_id uuid references public.pre_orders(id) on delete set null,
  event_day date not null default (timezone('utc', now()))::date,
  created_at timestamptz not null default now(),
  constraint product_share_conversion_order_check check (
    (event_type = 'conversion' and pre_order_id is not null and actor_id is not null)
    or (event_type <> 'conversion' and pre_order_id is null)
  )
);
create index if not exists product_share_events_product_day_idx
  on public.product_share_events(product_id, event_day, event_type);
create unique index if not exists product_share_events_visitor_daily_idx
  on public.product_share_events(product_id, event_type, visitor_token, event_day)
  where visitor_token is not null and event_type in ('visit', 'click');
alter table public.product_share_events enable row level security;
revoke all on public.product_share_events from anon, authenticated;

create or replace function public.record_product_share_event(
  p_product_id uuid,
  p_event_type text,
  p_visitor_token uuid default null,
  p_pre_order_id uuid default null
) returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_product public.products%rowtype;
  v_order public.pre_orders%rowtype;
begin
  if p_product_id is null or p_event_type not in ('visit', 'click', 'conversion') then
    raise exception 'INVALID_PRODUCT_SHARE_EVENT' using errcode = '22023';
  end if;
  select p.* into v_product
  from public.products p
  where p.id = p_product_id and p.status = 'active';
  if not found then
    raise exception 'PRODUCT_NOT_PUBLIC' using errcode = 'P0002';
  end if;

  if p_event_type = 'conversion' then
    if v_actor is null or p_pre_order_id is null then
      raise exception 'AUTHENTICATED_PURCHASE_REQUIRED' using errcode = '42501';
    end if;
    select po.* into v_order
    from public.pre_orders po
    where po.id = p_pre_order_id
      and po.product_id = p_product_id
      and po.user_id = v_actor
      and po.payment_status = 'paid'
      and po.status in ('accepted', 'completed');
    if not found then
      raise exception 'VERIFIED_PRODUCT_CONVERSION_REQUIRED' using errcode = '23514';
    end if;
  elsif p_pre_order_id is not null then
    raise exception 'ORDER_NOT_ALLOWED_FOR_NON_CONVERSION' using errcode = '22023';
  end if;

  insert into public.product_share_events (
    product_id, event_type, visitor_token, actor_id, pre_order_id
  ) values (
    p_product_id, p_event_type, p_visitor_token, v_actor,
    case when p_event_type = 'conversion' then p_pre_order_id else null end
  )
  on conflict do nothing;

  return found;
end;
$function$;
revoke all on function public.record_product_share_event(uuid, text, uuid, uuid) from public;
grant execute on function public.record_product_share_event(uuid, text, uuid, uuid) to anon, authenticated;

create or replace function public.get_product_share_analytics(p_product_id uuid)
returns table (visits bigint, clicks bigint, conversions bigint, unique_visitors bigint)
language sql
stable
security definer
set search_path = ''
as $function$
  select
    count(*) filter (where e.event_type = 'visit'),
    count(*) filter (where e.event_type = 'click'),
    count(*) filter (where e.event_type = 'conversion'),
    count(distinct e.visitor_token) filter (where e.event_type = 'visit')
  from public.product_share_events e
  where e.product_id = p_product_id
    and exists (
      select 1 from public.products p
      where p.id = e.product_id and (p.user_id = auth.uid() or public.has_role(auth.uid(), 'admin'::public.app_role))
    );
$function$;
revoke all on function public.get_product_share_analytics(uuid) from public, anon;
grant execute on function public.get_product_share_analytics(uuid) to authenticated;

create table if not exists public.agrilink_ad_events (
  id uuid primary key default gen_random_uuid(),
  ad_id uuid not null references public.agrilink_ads(id) on delete cascade,
  event_type text not null check (event_type in ('impression', 'click')),
  visitor_token uuid,
  actor_id uuid references public.users(id) on delete set null,
  event_day date not null default (timezone('utc', now()))::date,
  created_at timestamptz not null default now()
);
create index if not exists agrilink_ad_events_ad_day_idx
  on public.agrilink_ad_events(ad_id, event_day, event_type);
create unique index if not exists agrilink_ad_events_daily_dedupe_idx
  on public.agrilink_ad_events(ad_id, event_type, visitor_token, event_day)
  where visitor_token is not null;
alter table public.agrilink_ad_events enable row level security;
revoke all on public.agrilink_ad_events from anon, authenticated;

create or replace function public.record_agrilink_ad_event(
  p_ad_id uuid,
  p_event_type text,
  p_visitor_token uuid default null
) returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
begin
  if p_ad_id is null or p_event_type not in ('impression', 'click') then
    raise exception 'INVALID_AD_EVENT' using errcode = '22023';
  end if;
  if not exists (select 1 from public.agrilink_ads a where a.id = p_ad_id and a.status = 'active') then
    raise exception 'AD_NOT_ACTIVE' using errcode = 'P0002';
  end if;
  insert into public.agrilink_ad_events(ad_id, event_type, visitor_token, actor_id)
  values (p_ad_id, p_event_type, p_visitor_token, v_actor)
  on conflict do nothing;
  return found;
end;
$function$;
revoke all on function public.record_agrilink_ad_event(uuid, text, uuid) from public;
grant execute on function public.record_agrilink_ad_event(uuid, text, uuid) to anon, authenticated;

create or replace function public.get_agrilink_ad_analytics(p_ad_id uuid)
returns table (impressions bigint, clicks bigint, unique_visitors bigint, click_through_rate numeric)
language sql
stable
security definer
set search_path = ''
as $function$
  select
    count(*) filter (where e.event_type = 'impression'),
    count(*) filter (where e.event_type = 'click'),
    count(distinct e.visitor_token),
    case when count(*) filter (where e.event_type = 'impression') = 0 then 0::numeric
      else round(
        (count(*) filter (where e.event_type = 'click'))::numeric
        / (count(*) filter (where e.event_type = 'impression'))::numeric * 100, 2
      )
    end
  from public.agrilink_ad_events e
  where e.ad_id = p_ad_id
    and public.has_role(auth.uid(), 'admin'::public.app_role);
$function$;
revoke all on function public.get_agrilink_ad_analytics(uuid) from public, anon;
grant execute on function public.get_agrilink_ad_analytics(uuid) to authenticated;
