begin;

do $$
declare
  v_definition text;
begin
  select pg_get_functiondef('public.respond_to_pre_order(uuid,text)'::regprocedure)
  into v_definition;
  if position('get_or_create_conversation' in v_definition) = 0
    or position('v_order.user_id' in v_definition) = 0
    or position('v_product.user_id' in v_definition) = 0 then
    raise exception 'supplier acceptance must create the buyer/supplier direct conversation';
  end if;
  if position('if p_status = ''accepted'' then' in v_definition) = 0 then
    raise exception 'conversation creation must only occur on acceptance';
  end if;
end;
$$;

rollback;
