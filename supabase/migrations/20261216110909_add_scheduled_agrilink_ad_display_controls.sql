alter table public.agrilink_ads
  add column if not exists ad_category text not null default 'configured',
  add column if not exists display_mode text not null default 'toast',
  add column if not exists display_side text not null default 'right',
  add column if not exists audience_roles text[] not null default '{}'::text[],
  add column if not exists starts_at timestamptz,
  add column if not exists ends_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid='public.agrilink_ads'::regclass and conname='agrilink_ads_category_check') then
    alter table public.agrilink_ads add constraint agrilink_ads_category_check check (ad_category in ('client','partner','configured'));
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.agrilink_ads'::regclass and conname='agrilink_ads_display_mode_check') then
    alter table public.agrilink_ads add constraint agrilink_ads_display_mode_check check (display_mode in ('toast'));
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.agrilink_ads'::regclass and conname='agrilink_ads_display_side_check') then
    alter table public.agrilink_ads add constraint agrilink_ads_display_side_check check (display_side in ('left','right'));
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.agrilink_ads'::regclass and conname='agrilink_ads_schedule_check') then
    alter table public.agrilink_ads add constraint agrilink_ads_schedule_check check (ends_at is null or starts_at is null or ends_at > starts_at);
  end if;
end $$;

drop policy if exists "Anyone can read active Agrilink ads" on public.agrilink_ads;
create policy "Anyone can read scheduled active Agrilink ads"
on public.agrilink_ads for select
using (
  is_agrilink_admin()
  or (status = 'active' and (starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now()))
);
