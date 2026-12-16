-- Complete schema foundations that were previously provisioned manually in production.
-- Keep the migration replayable and align legacy ad image rules with the current campaign manager.
begin;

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
  constraint agrilink_ads_status_check check (status in ('draft','active','paused')),
  constraint agrilink_ads_rating_sum_check check (rating_sum >= 0),
  constraint agrilink_ads_rating_count_check check (rating_count >= 0),
  constraint agrilink_ads_rating_average_check check (rating_average between 0 and 5),
  constraint agrilink_ads_advertiser_name_length check (
    advertiser_name is null or (char_length(btrim(advertiser_name)) between 2 and 100)
  )
);

create table if not exists public.agrilink_ad_ratings (
  ad_id uuid not null references public.agrilink_ads(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (ad_id, user_id)
);

create index if not exists agrilink_ads_active_created_idx
  on public.agrilink_ads(created_at desc) where status = 'active';

alter table public.agrilink_ads
  drop constraint if exists agrilink_ads_image_urls_check;

alter table public.agrilink_ads enable row level security;
revoke all on public.agrilink_ads from public, anon, authenticated;
grant select on public.agrilink_ads to anon, authenticated;
grant insert, update, delete on public.agrilink_ads to authenticated;

drop policy if exists "Anyone can read active Agrilink ads" on public.agrilink_ads;
drop policy if exists "Anyone can read scheduled active Agrilink ads" on public.agrilink_ads;
create policy "Anyone can read scheduled active Agrilink ads"
on public.agrilink_ads for select to public
using (
  is_agrilink_admin()
  or (status = 'active' and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now()))
);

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

alter table public.agrilink_ad_ratings enable row level security;
revoke all on public.agrilink_ad_ratings from public, anon, authenticated;
grant select on public.agrilink_ad_ratings to authenticated;
drop policy if exists "Users can read their own Agrilink ad ratings" on public.agrilink_ad_ratings;
create policy "Users can read their own Agrilink ad ratings"
on public.agrilink_ad_ratings for select to authenticated
using (user_id = (select auth.uid()));

insert into storage.buckets (id, name, public, file_size_limit)
values ('chat-files', 'chat-files', false, 10485776)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit;

do $$
declare
  v_limit bigint;
  v_private boolean;
begin
  select file_size_limit, not public
    into v_limit, v_private
  from storage.buckets
  where id = 'chat-files';

  if v_limit is null or v_limit < 10485776 or v_private is distinct from true then
    raise exception 'Private chat bucket limit or visibility is incorrect';
  end if;
end;
$$;

commit;
