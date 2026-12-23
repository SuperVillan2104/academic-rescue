-- =============================================================================
-- Make Academic Rescue Free & Unlimited (Remove Credit Gate)
-- =============================================================================

-- Clear any previous INSUFFICIENT_CREDITS flags
UPDATE public.assignments
SET risk_reason = NULL
WHERE risk_reason = 'INSUFFICIENT_CREDITS';

-- Update reserve_rescue_credit to act purely as an atomic idempotency lock
-- without checking or decrementing rescue_credits.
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
  v_system_state text;
  v_rescue_enabled boolean;
BEGIN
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
      AND status <> 'FAILED'
  ) THEN
    RETURN false;
  END IF;

  UPDATE public.assignments
  SET
    system_state = 'AT_RISK',
    risk_reason = NULL,
    updated_at = now()
  WHERE id = p_assignment_id;

  RETURN true;
END;
$$;
