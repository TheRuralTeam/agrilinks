create table if not exists private.freight_schedule_change_events(
 id bigint generated always as identity primary key,
 freight_load_id uuid not null references public.freight_loads(id) on delete cascade,
 actor_id uuid not null references auth.users(id) on delete restrict,
 previous_pickup_start timestamptz,
 previous_pickup_end timestamptz,
 previous_expected_arrival timestamptz,
 new_pickup_start timestamptz not null,
 new_pickup_end timestamptz not null,
 new_expected_arrival timestamptz not null,
 created_at timestamptz not null default now()
);
alter table private.freight_schedule_change_events enable row level security;
revoke all on private.freight_schedule_change_events from public,anon,authenticated;
CREATE OR REPLACE FUNCTION public.update_driver_freight_schedule(p_freight_load_id uuid, p_pickup_window_start timestamp with time zone, p_pickup_window_end timestamp with time zone)
 RETURNS TABLE(freight_load_id uuid, pickup_window_start timestamp with time zone, pickup_window_end timestamp with time zone, expected_arrival_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_actor uuid:=auth.uid(); v_load public.freight_loads%rowtype; v_previous_start timestamptz; v_previous_end timestamptz; v_previous_eta timestamptz;
begin
 if v_actor is null then raise exception 'Authentication required' using errcode='42501'; end if;
 select * into v_load from public.freight_loads fl where fl.id=p_freight_load_id for update;
 if not found or v_load.driver_id is distinct from v_actor then raise exception 'Só o motorista atribuído pode reagendar esta carga.' using errcode='42501'; end if;
 if v_load.status not in ('accepted') or v_load.driver_pickup_confirmed_at is not null then raise exception 'A carga já iniciou a recolha ou a viagem e não pode ser reagendada.' using errcode='40001'; end if;
 if p_pickup_window_start is null or p_pickup_window_end is null or p_pickup_window_start<now()+interval '15 minutes' or p_pickup_window_start>now()+interval '180 days' or p_pickup_window_end<=p_pickup_window_start or p_pickup_window_end>p_pickup_window_start+interval '4 hours' then raise exception 'Escolhe uma janela futura de recolha com duração máxima de quatro horas.' using errcode='22023'; end if;
 perform private.assert_driver_freight_schedule_available(v_actor,v_load.id,p_pickup_window_start,p_pickup_window_end,coalesce(v_load.route_duration_minutes,240),coalesce(v_load.schedule_buffer_before_minutes,60),coalesce(v_load.schedule_buffer_after_minutes,120));
 v_previous_start:=v_load.pickup_window_start; v_previous_end:=v_load.pickup_window_end; v_previous_eta:=v_load.expected_arrival_at;
 update public.freight_loads fl set pickup_date=(p_pickup_window_start at time zone 'Africa/Luanda')::date,pickup_window_start=p_pickup_window_start,pickup_window_end=p_pickup_window_end,schedule_updated_at=now(),schedule_updated_by=v_actor,updated_at=now() where fl.id=v_load.id returning fl.* into v_load;
 insert into private.freight_schedule_change_events(freight_load_id,actor_id,previous_pickup_start,previous_pickup_end,previous_expected_arrival,new_pickup_start,new_pickup_end,new_expected_arrival)
 values(v_load.id,v_actor,v_previous_start,v_previous_end,v_previous_eta,v_load.pickup_window_start,v_load.pickup_window_end,v_load.expected_arrival_at);
 insert into public.notifications(user_id,type,title,message,metadata)
 select distinct participant.user_id,'freight_schedule_changed','Horário de recolha actualizado',
 format('O motorista actualizou a recolha de %s para %s. Consulta a operação para confirmar o novo horário.',v_load.product_name,to_char(v_load.pickup_window_start at time zone 'Africa/Luanda','DD/MM/YYYY HH24:MI')),
 jsonb_build_object('freight_load_id',v_load.id,'path','/cargas','pickup_window_start',v_load.pickup_window_start)
 from unnest(array[v_load.buyer_id,v_load.supplier_id]) participant(user_id) where participant.user_id is not null;
 return query select v_load.id,v_load.pickup_window_start,v_load.pickup_window_end,v_load.expected_arrival_at;
end; $function$
;
revoke all on function public.update_driver_freight_schedule(uuid,timestamptz,timestamptz) from public,anon;
grant execute on function public.update_driver_freight_schedule(uuid,timestamptz,timestamptz) to authenticated;
