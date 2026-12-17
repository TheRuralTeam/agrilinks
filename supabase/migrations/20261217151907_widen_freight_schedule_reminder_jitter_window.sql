CREATE OR REPLACE FUNCTION public.process_freight_schedule_reminders()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_count integer:=0;
begin
 with due as (
  select distinct fl.id freight_load_id,participant.user_id,reminder.kind reminder_kind,fl.pickup_window_start,fl.product_name,fl.origin_label,fl.destination_label
  from public.freight_loads fl cross join lateral(values('24h'::text,interval '24 hours'),('2h'::text,interval '2 hours'),('30m'::text,interval '30 minutes')) reminder(kind,lead_time)
  cross join lateral unnest(array[fl.driver_id,fl.buyer_id,fl.supplier_id]) participant(user_id)
  where participant.user_id is not null and fl.driver_id is not null and fl.status='accepted' and fl.driver_delivery_confirmed_at is null
   and fl.pickup_window_start>now() and fl.pickup_window_start<=now()+reminder.lead_time and fl.pickup_window_start>now()+reminder.lead_time-interval '10 minutes'
 ), inserted as (
  insert into private.freight_schedule_reminder_events(freight_load_id,user_id,reminder_kind,pickup_window_start)
  select freight_load_id,user_id,reminder_kind,pickup_window_start from due on conflict do nothing
  returning freight_load_id,user_id,reminder_kind,pickup_window_start
 )
 insert into public.notifications(user_id,type,title,message,metadata)
 select inserted.user_id,'freight_schedule_reminder',
  case inserted.reminder_kind when '24h' then 'Recolha amanhã' when '2h' then 'Recolha dentro de duas horas' else 'Recolha dentro de 30 minutos' end,
  format('A carga %s (%s → %s) tem recolha prevista para %s. Consulta a tua agenda AgriLink.',due.product_name,due.origin_label,due.destination_label,to_char(inserted.pickup_window_start at time zone 'Africa/Luanda','DD/MM/YYYY HH24:MI')),
  jsonb_build_object('freight_load_id',inserted.freight_load_id,'reminder_kind',inserted.reminder_kind,'pickup_window_start',inserted.pickup_window_start,'path','/cargas')
 from inserted join due on due.freight_load_id=inserted.freight_load_id and due.user_id=inserted.user_id and due.reminder_kind=inserted.reminder_kind and due.pickup_window_start=inserted.pickup_window_start;
 get diagnostics v_count=row_count; return v_count;
end; $function$
;
revoke all on function public.process_freight_schedule_reminders() from public,anon,authenticated;
