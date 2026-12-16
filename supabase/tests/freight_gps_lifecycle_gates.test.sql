do $$
declare d text;
begin
 select pg_get_functiondef('public.record_freight_load_location(uuid,double precision,double precision,double precision,double precision,double precision,boolean)'::regprocedure) into d;
 if position('supplier_handover_confirmed_at' in d)=0 or position('driver_pickup_confirmed_at' in d)=0 or position('driver_delivery_confirmed_at is null' in lower(d))=0 then raise exception 'LIVE_GPS_LIFECYCLE_GATE_MISSING'; end if;
 select pg_get_functiondef('public.record_freight_load_location_batch(uuid,uuid,jsonb)'::regprocedure) into d;
 if position('supplier_handover_confirmed_at' in d)=0 or position('driver_pickup_confirmed_at' in d)=0 or position('driver_delivery_confirmed_at is not null' in lower(d))=0 then raise exception 'OFFLINE_GPS_LIFECYCLE_GATE_MISSING'; end if;
end $$;