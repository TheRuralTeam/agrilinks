begin;

grant select (
  expected_arrival_at,
  pickup_window_start,
  pickup_window_end
) on public.freight_loads to authenticated;

commit;
