-- Executable supervisor plan submission and dependency advancement.
-- Plans are compiled into the existing consultative task queue; no side-effect task is enabled.

create or replace function public.submit_agent_execution_plan(
  p_requested_by uuid,
  p_goal text,
  p_idempotency_key text,
  p_steps jsonb
) returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_plan_id uuid;
  v_step jsonb;
  v_step_key text;
  v_agent_key text;
  v_task_type text;
  v_risk text;
  v_mode text;
  v_policy public.agent_task_policies%rowtype;
  v_agent public.agent_registry%rowtype;
  v_sequence integer := 0;
  v_keys text[] := '{}';
  v_dependencies text[];
  v_step_id uuid;
  v_task_id uuid;
begin
  if p_requested_by is null or length(btrim(coalesce(p_goal,''))) not between 1 and 2000
     or length(btrim(coalesce(p_idempotency_key,''))) not between 8 and 160
     or p_steps is null or jsonb_typeof(p_steps) is distinct from 'array'
     or jsonb_array_length(p_steps) not between 1 and 20 then
    raise exception 'INVALID_PLAN_INPUT' using errcode = '22023';
  end if;

  -- Validate all step identifiers and dependency references before writing anything.
  for v_step in select value from jsonb_array_elements(p_steps) loop
    if jsonb_typeof(v_step) is distinct from 'object'
       or (v_step ? 'depends_on' and jsonb_typeof(v_step->'depends_on') is distinct from 'array')
       or (v_step ? 'input_payload' and jsonb_typeof(v_step->'input_payload') is distinct from 'object') then
      raise exception 'INVALID_STEP_SHAPE' using errcode = '22023';
    end if;
    v_step_key := v_step->>'step_key';
    if v_step_key is null or v_step_key !~ '^[a-z][a-z0-9_]{1,63}$'
       or v_step_key = any(v_keys) then
      raise exception 'INVALID_OR_DUPLICATE_STEP_KEY' using errcode = '22023';
    end if;
    v_keys := array_append(v_keys, v_step_key);
  end loop;

  insert into public.agent_execution_plans(requested_by, goal, status, risk_level, autonomy_mode, idempotency_key, plan_payload)
  values (p_requested_by, btrim(p_goal), 'queued', 'low', 'suggest', btrim(p_idempotency_key),
          jsonb_build_object('step_count', jsonb_array_length(p_steps)))
  on conflict (idempotency_key) do nothing
  returning id into v_plan_id;

  if v_plan_id is null then
    select id into v_plan_id from public.agent_execution_plans where idempotency_key = btrim(p_idempotency_key);
    return v_plan_id;
  end if;

  for v_step in select value from jsonb_array_elements(p_steps) loop
    v_sequence := v_sequence + 1;
    v_step_key := v_step->>'step_key';
    v_agent_key := v_step->>'agent_key';
    v_task_type := v_step->>'task_type';
    v_risk := coalesce(v_step->>'risk_level','low');
    v_mode := coalesce(v_step->>'autonomy_mode','suggest');
    v_dependencies := coalesce(array(select jsonb_array_elements_text(coalesce(v_step->'depends_on','[]'::jsonb))), '{}');

    if exists (select 1 from unnest(v_dependencies) d where not (d = any(v_keys))) then
      raise exception 'UNKNOWN_STEP_DEPENDENCY' using errcode = '22023';
    end if;
    if exists (
      select 1 from unnest(v_dependencies) d
      where (select ordinality from jsonb_array_elements(p_steps) with ordinality x(value,ordinality)
             where value->>'step_key'=d) >= v_sequence
    ) then
      raise exception 'DEPENDENCY_MUST_PRECEDE_STEP' using errcode = '22023';
    end if;
    if v_mode not in ('observe','suggest') then
      raise exception 'AUTONOMOUS_SIDE_EFFECTS_NOT_ENABLED' using errcode = '42501';
    end if;

    select * into v_agent from public.agent_registry where agent_key=v_agent_key and enabled=true;
    if not found or not (v_task_type = any(v_agent.allowed_task_types))
       or not (v_risk = any(v_agent.allowed_risk_levels)) then
      raise exception 'AGENT_CAPABILITY_REJECTED' using errcode = '42501';
    end if;

    select * into v_policy from public.agent_task_policies where task_type=v_task_type;
    if not found or not v_policy.enabled
       or not (v_mode = any(v_policy.allowed_autonomy_modes))
       or (case v_risk when 'low' then 1 when 'medium' then 2 else 3 end) >
          (case v_policy.max_risk_level when 'low' then 1 when 'medium' then 2 else 3 end) then
      raise exception 'TASK_POLICY_REJECTED' using errcode = '42501';
    end if;

    insert into public.agent_plan_steps(
      plan_id,step_key,sequence_no,agent_key,task_type,status,risk_level,autonomy_mode,
      depends_on_step_keys,input_payload
    ) values (
      v_plan_id,v_step_key,v_sequence,v_agent_key,v_task_type,
      case when cardinality(v_dependencies)=0 then 'ready' else 'pending' end,
      v_risk,v_mode,v_dependencies,coalesce(v_step->'input_payload','{}'::jsonb)
    ) returning id into v_step_id;

    if cardinality(v_dependencies)=0 then
      insert into public.agent_tasks(
        task_type,status,risk_level,autonomy_mode,priority,requested_by,idempotency_key,
        input_payload,assigned_agent
      ) values (
        v_task_type,'queued',v_risk,v_mode,40,p_requested_by,
        left(p_idempotency_key || ':' || v_step_key,160),
        coalesce(v_step->'input_payload','{}'::jsonb),v_agent_key
      ) returning id into v_task_id;
      update public.agent_plan_steps set task_id=v_task_id,status='queued',updated_at=now() where id=v_step_id;
    end if;
  end loop;

  return v_plan_id;
end;
$$;

create or replace function public.advance_agent_execution_plan()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_step public.agent_plan_steps%rowtype;
  v_next public.agent_plan_steps%rowtype;
  v_plan_id uuid;
  v_all_terminal boolean;
  v_any_failed boolean;
begin
  if new.status not in ('completed','failed','cancelled')
     or old.status is not distinct from new.status then
    return new;
  end if;

  select * into v_step from public.agent_plan_steps where task_id=new.id;
  if not found then return new; end if;
  v_plan_id := v_step.plan_id;

  update public.agent_plan_steps
     set status=new.status, result_payload=new.result_payload, error_code=new.error_code,
         completed_at=case when new.status in ('completed','failed','cancelled') then now() else null end,
         updated_at=now()
   where id=v_step.id;

  if new.status='completed' then
    for v_next in
      select s.* from public.agent_plan_steps s
      where s.plan_id=v_plan_id and s.status='pending'
        and not exists (
          select 1 from unnest(s.depends_on_step_keys) dep
          join public.agent_plan_steps prior on prior.plan_id=s.plan_id and prior.step_key=dep
          where prior.status <> 'completed'
        )
      order by s.sequence_no
    loop
      insert into public.agent_tasks(
        task_type,status,risk_level,autonomy_mode,priority,requested_by,idempotency_key,
        input_payload,assigned_agent
      )
      select v_next.task_type,'queued',v_next.risk_level,v_next.autonomy_mode,40,p.requested_by,
             left(p.idempotency_key || ':' || v_next.step_key,160),v_next.input_payload,v_next.agent_key
      from public.agent_execution_plans p where p.id=v_plan_id
      returning id into v_next.task_id;
      update public.agent_plan_steps set task_id=v_next.task_id,status='queued',updated_at=now()
       where id=v_next.id;
    end loop;
  else
    update public.agent_plan_steps set status='skipped',updated_at=now()
     where plan_id=v_plan_id and status in ('pending','ready');
  end if;

  select bool_and(status in ('completed','failed','cancelled','skipped')),
         bool_or(status in ('failed','cancelled'))
    into v_all_terminal,v_any_failed
    from public.agent_plan_steps where plan_id=v_plan_id;

  if v_all_terminal then
    update public.agent_execution_plans
       set status=case when v_any_failed then 'failed' else 'completed' end,
           completed_at=now(),updated_at=now(),
           result_payload=jsonb_build_object('steps_completed',
             (select count(*) from public.agent_plan_steps where plan_id=v_plan_id and status='completed'))
     where id=v_plan_id;
  else
    update public.agent_execution_plans set status='running',started_at=coalesce(started_at,now()),updated_at=now()
     where id=v_plan_id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_advance_agent_execution_plan on public.agent_tasks;
create trigger trg_advance_agent_execution_plan
after update of status on public.agent_tasks
for each row execute function public.advance_agent_execution_plan();

revoke all on function public.submit_agent_execution_plan(uuid,text,text,jsonb) from public, anon, authenticated;
revoke all on function public.advance_agent_execution_plan() from public, anon, authenticated;
grant execute on function public.submit_agent_execution_plan(uuid,text,text,jsonb) to service_role;
