do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='agrilink_ads' and column_name='ad_category') then raise exception 'AD_CATEGORY_COLUMN_MISSING'; end if;
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='agrilink_ads' and column_name='display_side') then raise exception 'AD_DISPLAY_SIDE_COLUMN_MISSING'; end if;
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='agrilink_ads' and column_name='audience_roles') then raise exception 'AD_AUDIENCE_COLUMN_MISSING'; end if;
  if not exists (select 1 from pg_policy where polrelid='public.agrilink_ads'::regclass and polname='Anyone can read scheduled active Agrilink ads') then raise exception 'AD_SCHEDULE_RLS_MISSING'; end if;
  if has_table_privilege('anon','public.agrilink_ad_events','SELECT') or has_table_privilege('authenticated','public.agrilink_ad_events','INSERT') then raise exception 'AD_EVENT_TABLE_DIRECT_ACCESS'; end if;
  if not has_function_privilege('anon','public.record_agrilink_ad_event(uuid,text,uuid)','EXECUTE') then raise exception 'PUBLIC_AD_EVENT_RPC_MISSING'; end if;
end $$;