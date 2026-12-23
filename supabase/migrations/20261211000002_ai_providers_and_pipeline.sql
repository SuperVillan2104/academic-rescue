-- =============================================================================
-- AI Engine Overhaul: Provider Connections, Encrypted Vault, Usage, Jobs,
-- Sources, and Document Versioning (Additive Migration)
-- =============================================================================

-- 1. Extend user_preferences for AI mode and model selection
ALTER TABLE public.user_preferences
  ADD COLUMN IF NOT EXISTS ai_mode text NOT NULL DEFAULT 'built_in'
    CHECK (ai_mode IN ('built_in', 'byok')),
  ADD COLUMN IF NOT EXISTS preferred_ai_provider text NOT NULL DEFAULT 'gemini'
    CHECK (preferred_ai_provider IN ('gemini', 'anthropic', 'openai')),
  ADD COLUMN IF NOT EXISTS preferred_ai_model text NOT NULL DEFAULT 'gemini-3.5-flash-lite',
  ADD COLUMN IF NOT EXISTS built_in_monthly_limit integer NOT NULL DEFAULT 25
    CHECK (built_in_monthly_limit >= 0);

-- 2. Connected AI Providers (Public metadata only — never plaintext keys)
CREATE TABLE IF NOT EXISTS public.ai_provider_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('gemini', 'anthropic', 'openai')),
  auth_mode text NOT NULL DEFAULT 'api_key' CHECK (auth_mode IN ('api_key')),
  masked_key text NOT NULL,
  selected_model text NOT NULL,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'invalid', 'revoked', 'rate_limited')),
  last_validated_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, provider)
);

ALTER TABLE public.ai_provider_connections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_provider_connections_select_own" ON public.ai_provider_connections;
CREATE POLICY "ai_provider_connections_select_own"
  ON public.ai_provider_connections FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "ai_provider_connections_delete_own" ON public.ai_provider_connections;
CREATE POLICY "ai_provider_connections_delete_own"
  ON public.ai_provider_connections FOR DELETE
  USING (auth.uid() = user_id);

DROP TRIGGER IF EXISTS trg_ai_provider_connections_updated_at ON public.ai_provider_connections;
CREATE TRIGGER trg_ai_provider_connections_updated_at
  BEFORE UPDATE ON public.ai_provider_connections
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3. Private Encrypted AI Provider Secrets (AES-256-GCM ciphertext, ZERO client policies)
CREATE TABLE IF NOT EXISTS private.ai_provider_secrets (
  connection_id uuid PRIMARY KEY REFERENCES public.ai_provider_connections(id) ON DELETE CASCADE,
  encrypted_api_key text NOT NULL,
  key_version integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE private.ai_provider_secrets ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS trg_ai_provider_secrets_updated_at ON private.ai_provider_secrets;
CREATE TRIGGER trg_ai_provider_secrets_updated_at
  BEFORE UPDATE ON private.ai_provider_secrets
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- RPC helpers for private.ai_provider_secrets (service_role only)
CREATE OR REPLACE FUNCTION public.upsert_ai_provider_secret(
  p_connection_id uuid,
  p_encrypted_api_key text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $$
BEGIN
  INSERT INTO private.ai_provider_secrets (connection_id, encrypted_api_key, updated_at)
  VALUES (p_connection_id, p_encrypted_api_key, now())
  ON CONFLICT (connection_id) DO UPDATE SET
    encrypted_api_key = EXCLUDED.encrypted_api_key,
    updated_at = now();
END;
$$;

CREATE OR REPLACE FUNCTION public.get_ai_provider_secret(
  p_connection_id uuid
)
RETURNS TABLE (
  encrypted_api_key text,
  key_version integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $$
BEGIN
  RETURN QUERY
  SELECT s.encrypted_api_key, s.key_version
  FROM private.ai_provider_secrets AS s
  WHERE s.connection_id = p_connection_id;
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_ai_provider_secret(uuid, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_ai_provider_secret(uuid, text)
  TO service_role;

REVOKE ALL ON FUNCTION public.get_ai_provider_secret(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_ai_provider_secret(uuid)
  TO service_role;

-- 4. AI Generation Jobs (Multi-stage lifecycle & intermediate state persistence)
CREATE TABLE IF NOT EXISTS public.ai_generation_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  assignment_id uuid NOT NULL REFERENCES public.assignments(id) ON DELETE CASCADE,
  usage_mode text NOT NULL CHECK (usage_mode IN ('built_in', 'byok')),
  provider text NOT NULL CHECK (provider IN ('gemini', 'anthropic', 'openai')),
  model_name text NOT NULL,
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN (
      'queued',
      'analyzing',
      'researching',
      'outlining',
      'writing',
      'reviewing',
      'compiling',
      'completed',
      'failed',
      'cancelled'
    )),
  current_stage text NOT NULL DEFAULT 'queued',
  progress_percent integer NOT NULL DEFAULT 0 CHECK (progress_percent BETWEEN 0 AND 100),
  intermediate_state jsonb NOT NULL DEFAULT '{}'::jsonb,
  error_message text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_generation_jobs_assignment
  ON public.ai_generation_jobs (assignment_id, created_at DESC);

ALTER TABLE public.ai_generation_jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_generation_jobs_select_own" ON public.ai_generation_jobs;
CREATE POLICY "ai_generation_jobs_select_own"
  ON public.ai_generation_jobs FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "ai_generation_jobs_update_own" ON public.ai_generation_jobs;
CREATE POLICY "ai_generation_jobs_update_own"
  ON public.ai_generation_jobs FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP TRIGGER IF EXISTS trg_ai_generation_jobs_updated_at ON public.ai_generation_jobs;
CREATE TRIGGER trg_ai_generation_jobs_updated_at
  BEFORE UPDATE ON public.ai_generation_jobs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 5. AI Usage Records (Separate accounting for Built-in vs BYOK)
CREATE TABLE IF NOT EXISTS public.ai_usage_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  assignment_id uuid REFERENCES public.assignments(id) ON DELETE SET NULL,
  job_id uuid REFERENCES public.ai_generation_jobs(id) ON DELETE SET NULL,
  usage_mode text NOT NULL CHECK (usage_mode IN ('built_in', 'byok')),
  provider text NOT NULL CHECK (provider IN ('gemini', 'anthropic', 'openai')),
  model_name text NOT NULL,
  stage text NOT NULL DEFAULT 'full_pipeline',
  input_tokens integer,
  output_tokens integer,
  estimated_cost_usd numeric(10, 6),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_usage_records_user_month
  ON public.ai_usage_records (user_id, created_at DESC);

ALTER TABLE public.ai_usage_records ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_usage_records_select_own" ON public.ai_usage_records;
CREATE POLICY "ai_usage_records_select_own"
  ON public.ai_usage_records FOR SELECT
  USING (auth.uid() = user_id);

-- 6. Assignment Sources (User-supplied & retrieved source verification)
CREATE TABLE IF NOT EXISTS public.assignment_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  assignment_id uuid NOT NULL REFERENCES public.assignments(id) ON DELETE CASCADE,
  title text NOT NULL,
  author_or_org text,
  publication_date text,
  url text,
  publisher_domain text,
  extracted_evidence text,
  verification_status text NOT NULL DEFAULT 'user_supplied'
    CHECK (verification_status IN ('verified', 'partially_verified', 'user_supplied', 'not_verified')),
  retrieved_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_assignment_sources_assignment
  ON public.assignment_sources (assignment_id, created_at ASC);

ALTER TABLE public.assignment_sources ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "assignment_sources_select_own" ON public.assignment_sources;
CREATE POLICY "assignment_sources_select_own"
  ON public.assignment_sources FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "assignment_sources_insert_own" ON public.assignment_sources;
CREATE POLICY "assignment_sources_insert_own"
  ON public.assignment_sources FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "assignment_sources_update_own" ON public.assignment_sources;
CREATE POLICY "assignment_sources_update_own"
  ON public.assignment_sources FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "assignment_sources_delete_own" ON public.assignment_sources;
CREATE POLICY "assignment_sources_delete_own"
  ON public.assignment_sources FOR DELETE
  USING (auth.uid() = user_id);

-- 7. Document Versions & Quality Reports
CREATE TABLE IF NOT EXISTS public.assignment_document_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  assignment_id uuid NOT NULL REFERENCES public.assignments(id) ON DELETE CASCADE,
  version_number integer NOT NULL,
  structured_content jsonb NOT NULL,
  quality_report jsonb,
  provider text,
  model_name text,
  change_summary text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_assignment_doc_versions_assignment
  ON public.assignment_document_versions (assignment_id, version_number DESC);

ALTER TABLE public.assignment_document_versions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "assignment_document_versions_select_own" ON public.assignment_document_versions;
CREATE POLICY "assignment_document_versions_select_own"
  ON public.assignment_document_versions FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "assignment_document_versions_insert_own" ON public.assignment_document_versions;
CREATE POLICY "assignment_document_versions_insert_own"
  ON public.assignment_document_versions FOR INSERT
  WITH CHECK (auth.uid() = user_id);

-- 8. Extend public.ai_generations with provider, template, and quality_report
ALTER TABLE public.ai_generations
  ADD COLUMN IF NOT EXISTS provider text NOT NULL DEFAULT 'gemini',
  ADD COLUMN IF NOT EXISTS template_id text NOT NULL DEFAULT 'academic_essay',
  ADD COLUMN IF NOT EXISTS quality_report jsonb;
