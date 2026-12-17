CREATE OR REPLACE FUNCTION private.set_freight_schedule_defaults()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_local_start timestamptz;
begin
  if tg_op = 'INSERT' then
    if new.pickup_window_start is null then
      if new.pickup_date is not null then
        v_local_start := (new.pickup_date + time '08:00') at time zone 'Africa/Luanda';
        if new.pickup_date <= (now() at time zone 'Africa/Luanda')::date then
          v_local_start := greatest(v_local_start, now() + interval '45 minutes');
        end if;
      else
        v_local_start := now() + interval '60 minutes';
      end if;
      new.pickup_window_start := v_local_start;
    end if;
  elsif new.pickup_date is distinct from old.pickup_date
    and new.pickup_window_start is not distinct from old.pickup_window_start then
    if new.pickup_date is not null then
      v_local_start := (new.pickup_date + time '08:00') at time zone 'Africa/Luanda';
      if new.pickup_date <= (now() at time zone 'Africa/Luanda')::date then
        v_local_start := greatest(v_local_start, now() + interval '45 minutes');
      end if;
      new.pickup_window_start := v_local_start;
    end if;
  end if;

  if new.pickup_window_start is null then
    new.pickup_window_start := now() + interval '60 minutes';
  end if;

  if new.pickup_window_end is null
    or (tg_op = 'UPDATE'
      and new.pickup_window_start is distinct from old.pickup_window_start
      and new.pickup_window_end is not distinct from old.pickup_window_end) then
    new.pickup_window_end := new.pickup_window_start + interval '2 hours';
  end if;

  new.expected_arrival_at := new.pickup_window_start
    + pg_catalog.make_interval(mins => coalesce(new.route_duration_minutes, 240));
  return new;
end;
$function$
;
