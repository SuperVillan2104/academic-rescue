-- =============================================================================
-- Phase 4: Autonomous Deadline Monitoring, Credit Ledger & pg_cron Setup
-- =============================================================================

-- 1. Enable scheduling and async HTTP extensions
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- 2. Add risk_reason column to public.assignments
ALTER TABLE public.assignments
  ADD COLUMN IF NOT EXISTS risk_reason text;

-- 3. Allow 'QUEUED' / 'queued' status in public.ai_generations for async Phase 5 handoff
ALTER TABLE public.ai_generations
  DROP CONSTRAINT IF EXISTS ai_generations_status_check;

ALTER TABLE public.ai_generations
  ADD CONSTRAINT ai_generations_status_check
  CHECK (status IN ('queued', 'QUEUED', 'processing', 'completed', 'failed', 'cancelled'));

-- 4. Credit Transactions Ledger (Audit Trail)
CREATE TABLE IF NOT EXISTS public.credit_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  assignment_id uuid REFERENCES public.assignments(id) ON DELETE SET NULL,
  amount integer NOT NULL,
  reason text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_credit_transactions_user_created
  ON public.credit_transactions (user_id, created_at DESC);

ALTER TABLE public.credit_transactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "credit_transactions_select_own" ON public.credit_transactions;
CREATE POLICY "credit_transactions_select_own"
  ON public.credit_transactions FOR SELECT
  USING (auth.uid() = user_id);

-- 5. Atomic Credit Reservation RPC (service_role only)
CREATE OR REPLACE FUNCTION public.reserve_rescue_credit(
  p_user_id uuid,
  p_assignment_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_credits integer;
  v_system_state text;
  v_rescue_enabled boolean;
BEGIN
  -- Lock user's profile row to serialize concurrent credit deductions
  SELECT rescue_credits
  INTO v_credits
  FROM public.profiles
  WHERE id = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  -- Lock assignment row and verify idempotency invariants
  SELECT system_state, rescue_enabled
  INTO v_system_state, v_rescue_enabled
  FROM public.assignments
  WHERE id = p_assignment_id
    AND user_id = p_user_id
  FOR UPDATE;

  IF NOT FOUND OR v_system_state <> 'PENDING' OR v_rescue_enabled IS NOT TRUE THEN
    RETURN false;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.ai_generations
    WHERE assignment_id = p_assignment_id
  ) THEN
    RETURN false;
  END IF;

  IF v_credits IS NULL OR v_credits <= 0 THEN
    UPDATE public.assignments
    SET
      system_state = 'AT_RISK',
      risk_reason = 'INSUFFICIENT_CREDITS',
      updated_at = now()
    WHERE id = p_assignment_id;
    RETURN false;
  END IF;

  UPDATE public.profiles
  SET
    rescue_credits = rescue_credits - 1,
    updated_at = now()
  WHERE id = p_user_id;

  INSERT INTO public.credit_transactions (user_id, assignment_id, amount, reason)
  VALUES (p_user_id, p_assignment_id, -1, 'AUTO_RESCUE_TRIGGERED');

  UPDATE public.assignments
  SET
    system_state = 'AT_RISK',
    risk_reason = NULL,
    updated_at = now()
  WHERE id = p_assignment_id;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_rescue_credit(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_rescue_credit(uuid, uuid)
  TO service_role;

-- 6. Schedule pg_cron job every 15 minutes
DO $$
DECLARE
  v_job_id bigint;
BEGIN
  SELECT jobid INTO v_job_id
  FROM cron.job
  WHERE jobname = 'academic-rescue-deadline-worker'
  LIMIT 1;

  IF v_job_id IS NOT NULL THEN
    PERFORM cron.unschedule(v_job_id);
  END IF;
END;
$$;

SELECT cron.schedule(
  'academic-rescue-deadline-worker',
  '*/15 * * * *',
  $$
  SELECT net.http_post(
    url := 'https://fccvbagnkradlxrorhoo.supabase.co/functions/v1/deadline-worker',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', COALESCE(
        (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1),
        current_setting('app.settings.cron_secret', true),
        ''
      )
    ),
    body := '{}'::jsonb
  );
  $$
);
