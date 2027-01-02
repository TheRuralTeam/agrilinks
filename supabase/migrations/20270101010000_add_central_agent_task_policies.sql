-- Central policy registry for the existing multi-agent orchestrator.
-- This migration deliberately keeps autonomous side effects disabled.
BEGIN;

CREATE TABLE IF NOT EXISTS public.agent_task_policies (
  task_type text PRIMARY KEY CHECK (
    task_type IN (
      'sourcing_intake',
      'supplier_discovery',
      'quote_comparison',
      'missing_information_check',
      'notification_draft',
      'admin_review'
    )
  ),
  enabled boolean NOT NULL DEFAULT true,
  max_risk_level text NOT NULL DEFAULT 'low'
    CHECK (max_risk_level IN ('low','medium','high')),
  allowed_autonomy_modes text[] NOT NULL DEFAULT ARRAY['observe','suggest']::text[]
    CHECK (
      cardinality(allowed_autonomy_modes) > 0
      AND allowed_autonomy_modes <@ ARRAY['observe','suggest','execute_low_risk']::text[]
    ),
  auto_execute_enabled boolean NOT NULL DEFAULT false,
  approval_required_for_side_effects boolean NOT NULL DEFAULT true,
  policy_version integer NOT NULL DEFAULT 1 CHECK (policy_version > 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT auto_execute_enabled OR 'execute_low_risk' = ANY(allowed_autonomy_modes))
);

COMMENT ON TABLE public.agent_task_policies IS
  'Central allowlist and risk ceiling for agent task execution. Autonomous side effects remain disabled until explicitly reviewed.';
COMMENT ON COLUMN public.agent_task_policies.approval_required_for_side_effects IS
  'Side effects that change marketplace, identity, financial, legal or user-visible state require a separate approval workflow.';

INSERT INTO public.agent_task_policies
  (task_type, enabled, max_risk_level, allowed_autonomy_modes, auto_execute_enabled, approval_required_for_side_effects, policy_version)
VALUES
  ('sourcing_intake', true, 'low', ARRAY['observe','suggest']::text[], false, true, 1),
  ('supplier_discovery', true, 'low', ARRAY['observe','suggest']::text[], false, true, 1),
  ('quote_comparison', true, 'low', ARRAY['observe','suggest']::text[], false, true, 1),
  ('missing_information_check', true, 'low', ARRAY['observe','suggest']::text[], false, true, 1),
  ('notification_draft', true, 'medium', ARRAY['observe','suggest']::text[], false, true, 1),
  ('admin_review', true, 'low', ARRAY['observe','suggest']::text[], false, true, 1)
ON CONFLICT (task_type) DO NOTHING;

ALTER TABLE public.agent_task_policies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.agent_task_policies FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.agent_task_policies TO service_role;

CREATE OR REPLACE FUNCTION public.get_agent_task_policy(p_task_type text)
RETURNS TABLE (
  task_type text,
  enabled boolean,
  max_risk_level text,
  allowed_autonomy_modes text[],
  auto_execute_enabled boolean,
  approval_required_for_side_effects boolean,
  policy_version integer
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT
    p.task_type,
    p.enabled,
    p.max_risk_level,
    p.allowed_autonomy_modes,
    p.auto_execute_enabled,
    p.approval_required_for_side_effects,
    p.policy_version
  FROM public.agent_task_policies AS p
  WHERE p.task_type = p_task_type
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_agent_task_policy(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_agent_task_policy(text) TO service_role;

COMMIT;
