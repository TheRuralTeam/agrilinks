-- Durable supervisor plans and specialized agent registry.
-- This migration deliberately does not enable autonomous side effects or alter existing task policies.

create table if not exists public.agent_registry (
  agent_key text primary key,
  display_name text not null,
  domain text not null,
  description text not null,
  allowed_task_types text[] not null default '{}',
  allowed_risk_levels text[] not null default array['low']::text[],
  enabled boolean not null default true,
  config_version integer not null default 1,
  updated_at timestamptz not null default now(),
  constraint agent_registry_key_check check (agent_key ~ '^[a-z][a-z0-9_]{2,48}$'),
  constraint agent_registry_domain_check check (domain in ('supervisor','operations','logistics','finance','support')),
  constraint agent_registry_task_types_check check (
    allowed_task_types <@ array[
      'sourcing_intake','supplier_discovery','quote_comparison',
      'missing_information_check','notification_draft','admin_review'
    ]::text[]
  ),
  constraint agent_registry_risk_levels_check check (
    cardinality(allowed_risk_levels) > 0
    and allowed_risk_levels <@ array['low','medium','high']::text[]
  ),
  constraint agent_registry_config_version_check check (config_version > 0)
);

create table if not exists public.agent_execution_plans (
  id uuid primary key default gen_random_uuid(),
  requested_by uuid references auth.users(id) on delete set null,
  goal text not null,
  status text not null default 'draft',
  risk_level text not null default 'low',
  autonomy_mode text not null default 'observe',
  idempotency_key text not null unique,
  plan_payload jsonb not null default '{}'::jsonb,
  result_payload jsonb,
  error_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  constraint agent_execution_plans_goal_check check (length(btrim(goal)) between 1 and 2000),
  constraint agent_execution_plans_status_check check (
    status in ('draft','queued','running','waiting_approval','completed','failed','cancelled')
  ),
  constraint agent_execution_plans_risk_check check (risk_level in ('low','medium','high')),
  constraint agent_execution_plans_autonomy_check check (
    autonomy_mode in ('observe','suggest','execute_low_risk')
  ),
  constraint agent_execution_plans_payload_check check (
    jsonb_typeof(plan_payload) = 'object'
    and (result_payload is null or jsonb_typeof(result_payload) = 'object')
  ),
  constraint agent_execution_plans_idempotency_check check (length(btrim(idempotency_key)) between 8 and 160),
  constraint agent_execution_plans_completion_check check (
    (status <> 'completed' or completed_at is not null)
  )
);

create table if not exists public.agent_plan_steps (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.agent_execution_plans(id) on delete restrict,
  step_key text not null,
  sequence_no integer not null,
  agent_key text not null references public.agent_registry(agent_key) on delete restrict,
  task_type text not null,
  status text not null default 'pending',
  risk_level text not null default 'low',
  autonomy_mode text not null default 'observe',
  depends_on_step_keys text[] not null default '{}',
  input_payload jsonb not null default '{}'::jsonb,
  result_payload jsonb,
  task_id uuid references public.agent_tasks(id) on delete restrict,
  approval_id uuid references public.agent_approvals(id) on delete restrict,
  error_code text,
  attempt_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  constraint agent_plan_steps_key_check check (step_key ~ '^[a-z][a-z0-9_]{1,63}$'),
  constraint agent_plan_steps_sequence_check check (sequence_no between 1 and 100),
  constraint agent_plan_steps_task_type_check check (
    task_type in (
      'sourcing_intake','supplier_discovery','quote_comparison',
      'missing_information_check','notification_draft','admin_review'
    )
  ),
  constraint agent_plan_steps_status_check check (
    status in ('pending','ready','queued','running','waiting_approval','completed','failed','skipped','cancelled')
  ),
  constraint agent_plan_steps_risk_check check (risk_level in ('low','medium','high')),
  constraint agent_plan_steps_autonomy_check check (
    autonomy_mode in ('observe','suggest','execute_low_risk')
  ),
  constraint agent_plan_steps_payload_check check (
    jsonb_typeof(input_payload) = 'object'
    and (result_payload is null or jsonb_typeof(result_payload) = 'object')
  ),
  constraint agent_plan_steps_attempt_check check (attempt_count >= 0),
  constraint agent_plan_steps_unique_key unique (plan_id, step_key),
  constraint agent_plan_steps_unique_sequence unique (plan_id, sequence_no),
  constraint agent_plan_steps_not_self_dependent check (not (step_key = any(depends_on_step_keys)))
);

create unique index if not exists agent_plan_steps_task_id_uidx
  on public.agent_plan_steps(task_id) where task_id is not null;
create index if not exists agent_execution_plans_queue_idx
  on public.agent_execution_plans(status, updated_at)
  where status in ('queued','running','waiting_approval');
create index if not exists agent_plan_steps_ready_idx
  on public.agent_plan_steps(plan_id, status, sequence_no)
  where status in ('pending','ready','queued','waiting_approval');

alter table public.agent_registry enable row level security;
alter table public.agent_execution_plans enable row level security;
alter table public.agent_plan_steps enable row level security;

revoke all on public.agent_registry, public.agent_execution_plans, public.agent_plan_steps from anon, authenticated;
grant all on public.agent_registry, public.agent_execution_plans, public.agent_plan_steps to service_role;

insert into public.agent_registry (
  agent_key, display_name, domain, description, allowed_task_types, allowed_risk_levels
) values
  ('supervisor', 'Supervisor central', 'supervisor',
   'Interpreta objectivos, decompõe trabalho, coordena agentes e valida resultados. Não executa efeitos externos directamente.',
   array['sourcing_intake','supplier_discovery','quote_comparison','missing_information_check','notification_draft','admin_review'],
   array['low','medium','high']),
  ('operations_agent', 'Agente de operações', 'operations',
   'Analisa encomendas, fornecedores, compradores e processos de sourcing.',
   array['sourcing_intake','supplier_discovery','missing_information_check'],
   array['low','medium']),
  ('logistics_agent', 'Agente de logística', 'logistics',
   'Analisa cargas, propostas de transporte, rotas e estados de entrega.',
   array['missing_information_check'],
   array['low','medium']),
  ('finance_agent', 'Agente financeiro', 'finance',
   'Consulta e reconcilia informação financeira; não confirma crédito bancário nem liberta fundos.',
   array['missing_information_check','admin_review'],
   array['low','high']),
  ('support_agent', 'Agente de suporte', 'support',
   'Diagnostica falhas, reúne contexto permitido e prepara orientações de resolução.',
   array['missing_information_check','notification_draft'],
   array['low','medium'])
on conflict (agent_key) do update set
  display_name = excluded.display_name,
  domain = excluded.domain,
  description = excluded.description,
  allowed_task_types = excluded.allowed_task_types,
  allowed_risk_levels = excluded.allowed_risk_levels,
  enabled = excluded.enabled,
  config_version = public.agent_registry.config_version + 1,
  updated_at = now();

comment on table public.agent_registry is
  'Service-role-only registry of specialized AgriLink agents and their bounded capabilities.';
comment on table public.agent_execution_plans is
  'Durable supervisor plans. Persisted plans do not imply permission to execute side effects.';
comment on table public.agent_plan_steps is
  'Ordered and dependency-aware steps belonging to a supervisor execution plan.';
