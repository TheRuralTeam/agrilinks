-- Persist deterministic product-image preflight evidence without claiming semantic classification.
BEGIN;

CREATE TABLE IF NOT EXISTS public.product_image_preflight_audits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL,
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  storage_path text NOT NULL,
  integrity_status text NOT NULL CHECK (integrity_status IN ('passed', 'failed')),
  failure_code text,
  image_format text CHECK (image_format IS NULL OR image_format IN ('jpeg', 'png', 'webp')),
  width integer CHECK (width IS NULL OR width > 0),
  height integer CHECK (height IS NULL OR height > 0),
  byte_length bigint CHECK (byte_length IS NULL OR byte_length > 0),
  sha256 text CHECK (sha256 IS NULL OR sha256 ~ '^[0-9a-f]{64}$'),
  semantic_status text NOT NULL DEFAULT 'not_evaluated'
    CHECK (semantic_status = 'not_evaluated'),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT product_image_preflight_audits_failure_shape CHECK (
    (integrity_status = 'passed' AND failure_code IS NULL AND sha256 IS NOT NULL
      AND image_format IS NOT NULL AND width IS NOT NULL AND height IS NOT NULL
      AND byte_length IS NOT NULL)
    OR
    (integrity_status = 'failed' AND failure_code IS NOT NULL)
  ),
  UNIQUE (request_id, storage_path)
);

CREATE INDEX IF NOT EXISTS idx_product_image_preflight_audits_owner_created
  ON public.product_image_preflight_audits(owner_id, created_at DESC);

ALTER TABLE public.product_image_preflight_audits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.product_image_preflight_audits FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.product_image_preflight_audits TO service_role;

COMMENT ON TABLE public.product_image_preflight_audits IS
  'Service-role-only evidence for deterministic image integrity checks. semantic_status remains not_evaluated until a separately validated classifier exists.';

COMMIT;
