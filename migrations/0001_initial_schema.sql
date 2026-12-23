-- =============================================================================
-- Academic Rescue — AWS Amplify Gen 3 PostgreSQL Schema
-- =============================================================================
-- Key differences from the legacy Supabase schema:
--   1. All user ID columns (profiles.id, *.user_id) use `text` to match
--      Amplify Gen 3 Better Auth `auth.uid()` return type.
--   2. Explicit `GRANT ... TO authenticated` statements are included on every
--      public table so PostgREST queries do not fail with 42501.
--   3. All RLS policies target `TO authenticated` and wrap `(select auth.uid())`
--      for per-query evaluation and optimal planner caching.
--   4. Sensitive token vaults (`private.oauth_tokens`, `private.ai_provider_secrets`)
--      live in the `private` schema (never exposed via `/rest`) with RLS enabled
--      and zero client policies — accessible only to server-side AWS Lambdas.
--   5. `pg_cron` / `pg_net` are omitted; scheduled deadline monitoring runs via
--      Amazon EventBridge Scheduler invoking the `deadline-worker` Lambda every
--      15 minutes (`rate(15 minutes)`).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Private Schema & Utility Trigger Function
-- ---------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- 2. Profiles
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id text PRIMARY KEY,
  email text NOT NULL,
  full_name text,
  avatar_url text,
  timezone text NOT NULL DEFAULT 'Asia/Kolkata',
  rescue_credits integer NOT NULL DEFAULT 2 CHECK (rescue_credits >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO authenticated;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
CREATE POLICY "profiles_select_own"
  ON public.profiles FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = id);

DROP POLICY IF EXISTS "profiles_insert_own" ON public.profiles;
CREATE POLICY "profiles_insert_own"
  ON public.profiles FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = id);

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = id)
  WITH CHECK ((select auth.uid()) = id);

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 3. User Preferences
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_preferences (
  user_id text PRIMARY KEY,
  global_rescue_enabled boolean NOT NULL DEFAULT true,
  default_rescue_minutes_before integer NOT NULL DEFAULT 60 CHECK (default_rescue_minutes_before > 0),
  preferred_export_format text NOT NULL DEFAULT 'docx'
    CHECK (preferred_export_format IN ('docx', 'pdf', 'markdown')),
  academic_level text NOT NULL DEFAULT 'undergraduate'
    CHECK (academic_level IN ('high_school', 'undergraduate', 'graduate', 'doctoral')),
  default_citation_style text NOT NULL DEFAULT 'APA'
    CHECK (default_citation_style IN ('APA', 'MLA', 'Chicago', 'IEEE', 'Harvard')),
  notify_in_app boolean NOT NULL DEFAULT true,
  notify_extension boolean NOT NULL DEFAULT true,
  ai_mode text NOT NULL DEFAULT 'built_in'
    CHECK (ai_mode IN ('built_in', 'byok')),
  preferred_ai_provider text NOT NULL DEFAULT 'gemini'
    CHECK (preferred_ai_provider IN ('gemini', 'anthropic', 'openai')),
  preferred_ai_model text NOT NULL DEFAULT 'gemini-3.5-flash-lite',
  built_in_monthly_limit integer NOT NULL DEFAULT 25
    CHECK (built_in_monthly_limit >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_preferences TO authenticated;
ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_preferences_select_own" ON public.user_preferences;
CREATE POLICY "user_preferences_select_own"
  ON public.user_preferences FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "user_preferences_insert_own" ON public.user_preferences;
CREATE POLICY "user_preferences_insert_own"
  ON public.user_preferences FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "user_preferences_update_own" ON public.user_preferences;
CREATE POLICY "user_preferences_update_own"
  ON public.user_preferences FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "user_preferences_delete_own" ON public.user_preferences;
CREATE POLICY "user_preferences_delete_own"
  ON public.user_preferences FOR DELETE
  TO authenticated
  USING ((select auth.uid()) = user_id);

DROP TRIGGER IF EXISTS trg_user_preferences_updated_at ON public.user_preferences;
CREATE TRIGGER trg_user_preferences_updated_at
  BEFORE UPDATE ON public.user_preferences
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 4. Connected Accounts (Public Metadata Only)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.connected_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
  provider text NOT NULL DEFAULT 'google_classroom',
  provider_account_id text NOT NULL,
  provider_email text,
  scopes text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'revoked', 'expired', 'error')),
  last_synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, provider, provider_account_id)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.connected_accounts TO authenticated;
ALTER TABLE public.connected_accounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "connected_accounts_select_own" ON public.connected_accounts;
CREATE POLICY "connected_accounts_select_own"
  ON public.connected_accounts FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "connected_accounts_insert_own" ON public.connected_accounts;
CREATE POLICY "connected_accounts_insert_own"
  ON public.connected_accounts FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "connected_accounts_update_own" ON public.connected_accounts;
CREATE POLICY "connected_accounts_update_own"
  ON public.connected_accounts FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "connected_accounts_delete_own" ON public.connected_accounts;
CREATE POLICY "connected_accounts_delete_own"
  ON public.connected_accounts FOR DELETE
  TO authenticated
  USING ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- 5. Private OAuth Token Vault (Zero Client Policies — Server Lambda Only)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS private.oauth_tokens (
  account_id uuid PRIMARY KEY REFERENCES public.connected_accounts(id) ON DELETE CASCADE,
  refresh_token text NOT NULL,
  access_token text,
  expires_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE private.oauth_tokens ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS trg_oauth_tokens_updated_at ON private.oauth_tokens;
CREATE TRIGGER trg_oauth_tokens_updated_at
  BEFORE UPDATE ON private.oauth_tokens
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 6. Courses
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.courses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
  connected_account_id uuid REFERENCES public.connected_accounts(id) ON DELETE SET NULL,
  google_course_id text NOT NULL,
  name text NOT NULL,
  section text,
  course_state text NOT NULL DEFAULT 'ACTIVE'
    CHECK (course_state IN ('ACTIVE', 'ARCHIVED', 'PROVISIONED', 'DECLINED', 'SUSPENDED')),
  alternate_link text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, google_course_id)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.courses TO authenticated;
ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "courses_select_own" ON public.courses;
CREATE POLICY "courses_select_own"
  ON public.courses FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "courses_insert_own" ON public.courses;
CREATE POLICY "courses_insert_own"
  ON public.courses FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "courses_update_own" ON public.courses;
CREATE POLICY "courses_update_own"
  ON public.courses FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "courses_delete_own" ON public.courses;
CREATE POLICY "courses_delete_own"
  ON public.courses FOR DELETE
  TO authenticated
  USING ((select auth.uid()) = user_id);

DROP TRIGGER IF EXISTS trg_courses_updated_at ON public.courses;
CREATE TRIGGER trg_courses_updated_at
  BEFORE UPDATE ON public.courses
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 7. Assignments & Dual State Machine
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  google_coursework_id text NOT NULL,
  google_submission_id text,
  title text NOT NULL,
  description text,
  alternate_link text,
  due_at timestamptz,
  max_points numeric(8, 2),
  materials jsonb NOT NULL DEFAULT '[]'::jsonb,
  lms_submission_state text NOT NULL DEFAULT 'NEW'
    CHECK (lms_submission_state IN ('NEW', 'CREATED', 'TURNED_IN', 'RETURNED', 'RECLAIMED_BY_STUDENT')),
  system_state text NOT NULL DEFAULT 'NO_DUE_DATE'
    CHECK (system_state IN (
      'NO_DUE_DATE',
      'UPCOMING',
      'PENDING',
      'AT_RISK',
      'RESCUE_PROCESSING',
      'DRAFT_READY',
      'UNDER_REVIEW',
      'SUBMITTED',
      'OVERDUE',
      'FAILED'
    )),
  rescue_enabled boolean NOT NULL DEFAULT true,
  risk_reason text,
  last_exported_at timestamptz,
  last_export_format text
    CHECK (last_export_format IS NULL OR last_export_format IN ('DOCX', 'PDF', 'TEXT')),
  last_synced_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, google_coursework_id)
);

CREATE INDEX IF NOT EXISTS idx_assignments_active_monitoring
  ON public.assignments (user_id, due_at)
  WHERE system_state NOT IN ('SUBMITTED', 'NO_DUE_DATE');

GRANT SELECT, INSERT, UPDATE, DELETE ON public.assignments TO authenticated;
ALTER TABLE public.assignments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "assignments_select_own" ON public.assignments;
CREATE POLICY "assignments_select_own"
  ON public.assignments FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "assignments_insert_own" ON public.assignments;
CREATE POLICY "assignments_insert_own"
  ON public.assignments FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "assignments_update_own" ON public.assignments;
CREATE POLICY "assignments_update_own"
  ON public.assignments FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "assignments_delete_own" ON public.assignments;
CREATE POLICY "assignments_delete_own"
  ON public.assignments FOR DELETE
  TO authenticated
  USING ((select auth.uid()) = user_id);

DROP TRIGGER IF EXISTS trg_assignments_updated_at ON public.assignments;
CREATE TRIGGER trg_assignments_updated_at
  BEFORE UPDATE ON public.assignments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 8. AI Generations (Audit, Structured Documents & Usage Telemetry)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_generations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
  assignment_id uuid NOT NULL UNIQUE REFERENCES public.assignments(id) ON DELETE CASCADE,
  model_name text NOT NULL,
  prompt_version text NOT NULL,
  status text NOT NULL DEFAULT 'processing'
    CHECK (status IN ('processing', 'completed', 'failed', 'cancelled', 'GENERATING', 'DRAFT_READY', 'FAILED', 'QUEUED')),
  generated_content text,
  edited_content text,
  structured_content jsonb,
  deliverable_format text
    CHECK (deliverable_format IS NULL OR deliverable_format IN ('DOCX', 'PDF', 'CODE', 'TEXT')),
  provider text NOT NULL DEFAULT 'gemini',
  template_id text NOT NULL DEFAULT 'academic_essay',
  quality_report jsonb,
  input_tokens integer,
  output_tokens integer,
  citations_needed_count integer NOT NULL DEFAULT 0,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.ai_generations TO authenticated;
ALTER TABLE public.ai_generations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_generations_select_own" ON public.ai_generations;
CREATE POLICY "ai_generations_select_own"
  ON public.ai_generations FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "ai_generations_insert_own" ON public.ai_generations;
CREATE POLICY "ai_generations_insert_own"
  ON public.ai_generations FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "ai_generations_update_own" ON public.ai_generations;
CREATE POLICY "ai_generations_update_own"
  ON public.ai_generations FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "ai_generations_delete_own" ON public.ai_generations;
CREATE POLICY "ai_generations_delete_own"
  ON public.ai_generations FOR DELETE
  TO authenticated
  USING ((select auth.uid()) = user_id);

DROP TRIGGER IF EXISTS trg_ai_generations_updated_at ON public.ai_generations;
CREATE TRIGGER trg_ai_generations_updated_at
  BEFORE UPDATE ON public.ai_generations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 9. Generated Documents (Editable Drafts)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.generated_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
  assignment_id uuid NOT NULL REFERENCES public.assignments(id) ON DELETE CASCADE,
  generation_id uuid REFERENCES public.ai_generations(id) ON DELETE SET NULL,
  title text NOT NULL,
  content_markdown text NOT NULL,
  content_html text,
  student_edited boolean NOT NULL DEFAULT false,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.generated_documents TO authenticated;
ALTER TABLE public.generated_documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "generated_documents_select_own" ON public.generated_documents;
CREATE POLICY "generated_documents_select_own"
  ON public.generated_documents FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "generated_documents_insert_own" ON public.generated_documents;
CREATE POLICY "generated_documents_insert_own"
  ON public.generated_documents FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "generated_documents_update_own" ON public.generated_documents;
CREATE POLICY "generated_documents_update_own"
  ON public.generated_documents FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "generated_documents_delete_own" ON public.generated_documents;
CREATE POLICY "generated_documents_delete_own"
  ON public.generated_documents FOR DELETE
  TO authenticated
  USING ((select auth.uid()) = user_id);

DROP TRIGGER IF EXISTS trg_generated_documents_updated_at ON public.generated_documents;
CREATE TRIGGER trg_generated_documents_updated_at
  BEFORE UPDATE ON public.generated_documents
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 10. Notifications
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
  assignment_id uuid REFERENCES public.assignments(id) ON DELETE CASCADE,
  channel text NOT NULL DEFAULT 'in_app'
    CHECK (channel IN ('in_app', 'extension', 'both')),
  type text NOT NULL
    CHECK (type IN ('at_risk', 'draft_ready', 'sync_error', 'generation_failed', 'reminder')),
  title text NOT NULL,
  body text NOT NULL,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
  ON public.notifications (user_id, created_at DESC)
  WHERE read_at IS NULL;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.notifications TO authenticated;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "notifications_select_own" ON public.notifications;
CREATE POLICY "notifications_select_own"
  ON public.notifications FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "notifications_insert_own" ON public.notifications;
CREATE POLICY "notifications_insert_own"
  ON public.notifications FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "notifications_update_own" ON public.notifications;
CREATE POLICY "notifications_update_own"
  ON public.notifications FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "notifications_delete_own" ON public.notifications;
CREATE POLICY "notifications_delete_own"
  ON public.notifications FOR DELETE
  TO authenticated
  USING ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- 11. Credit Transactions Ledger (Legacy Compatibility)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.credit_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
  assignment_id uuid REFERENCES public.assignments(id) ON DELETE SET NULL,
  amount integer NOT NULL,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.credit_transactions TO authenticated;
ALTER TABLE public.credit_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "credit_transactions_select_own" ON public.credit_transactions;
CREATE POLICY "credit_transactions_select_own"
  ON public.credit_transactions FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- 12. AI Provider Connections (Public Metadata Only) & Encrypted Vault
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_provider_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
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

GRANT SELECT, DELETE ON public.ai_provider_connections TO authenticated;
ALTER TABLE public.ai_provider_connections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_provider_connections_select_own" ON public.ai_provider_connections;
CREATE POLICY "ai_provider_connections_select_own"
  ON public.ai_provider_connections FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "ai_provider_connections_delete_own" ON public.ai_provider_connections;
CREATE POLICY "ai_provider_connections_delete_own"
  ON public.ai_provider_connections FOR DELETE
  TO authenticated
  USING ((select auth.uid()) = user_id);

DROP TRIGGER IF EXISTS trg_ai_provider_connections_updated_at ON public.ai_provider_connections;
CREATE TRIGGER trg_ai_provider_connections_updated_at
  BEFORE UPDATE ON public.ai_provider_connections
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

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

-- ---------------------------------------------------------------------------
-- 13. AI Generation Jobs, Usage Records, Sources & Document Versions
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_generation_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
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

GRANT SELECT, UPDATE ON public.ai_generation_jobs TO authenticated;
ALTER TABLE public.ai_generation_jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_generation_jobs_select_own" ON public.ai_generation_jobs;
CREATE POLICY "ai_generation_jobs_select_own"
  ON public.ai_generation_jobs FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "ai_generation_jobs_update_own" ON public.ai_generation_jobs;
CREATE POLICY "ai_generation_jobs_update_own"
  ON public.ai_generation_jobs FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

DROP TRIGGER IF EXISTS trg_ai_generation_jobs_updated_at ON public.ai_generation_jobs;
CREATE TRIGGER trg_ai_generation_jobs_updated_at
  BEFORE UPDATE ON public.ai_generation_jobs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.ai_usage_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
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

GRANT SELECT ON public.ai_usage_records TO authenticated;
ALTER TABLE public.ai_usage_records ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_usage_records_select_own" ON public.ai_usage_records;
CREATE POLICY "ai_usage_records_select_own"
  ON public.ai_usage_records FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);

CREATE TABLE IF NOT EXISTS public.assignment_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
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

GRANT SELECT, INSERT, UPDATE, DELETE ON public.assignment_sources TO authenticated;
ALTER TABLE public.assignment_sources ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "assignment_sources_select_own" ON public.assignment_sources;
CREATE POLICY "assignment_sources_select_own"
  ON public.assignment_sources FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "assignment_sources_insert_own" ON public.assignment_sources;
CREATE POLICY "assignment_sources_insert_own"
  ON public.assignment_sources FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "assignment_sources_update_own" ON public.assignment_sources;
CREATE POLICY "assignment_sources_update_own"
  ON public.assignment_sources FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "assignment_sources_delete_own" ON public.assignment_sources;
CREATE POLICY "assignment_sources_delete_own"
  ON public.assignment_sources FOR DELETE
  TO authenticated
  USING ((select auth.uid()) = user_id);

CREATE TABLE IF NOT EXISTS public.assignment_document_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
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

GRANT SELECT, INSERT ON public.assignment_document_versions TO authenticated;
ALTER TABLE public.assignment_document_versions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "assignment_document_versions_select_own" ON public.assignment_document_versions;
CREATE POLICY "assignment_document_versions_select_own"
  ON public.assignment_document_versions FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "assignment_document_versions_insert_own" ON public.assignment_document_versions;
CREATE POLICY "assignment_document_versions_insert_own"
  ON public.assignment_document_versions FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);
