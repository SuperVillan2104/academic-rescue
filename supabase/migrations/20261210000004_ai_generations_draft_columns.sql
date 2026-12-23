-- =============================================================================
-- Phase 5: AI Generations Draft Storage & Status Alignment
-- =============================================================================

ALTER TABLE public.ai_generations
  ADD COLUMN IF NOT EXISTS generated_content text,
  ADD COLUMN IF NOT EXISTS edited_content text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.ai_generations
  DROP CONSTRAINT IF EXISTS ai_generations_status_check;

ALTER TABLE public.ai_generations
  ADD CONSTRAINT ai_generations_status_check
  CHECK (
    status IN (
      'queued',
      'QUEUED',
      'GENERATING',
      'processing',
      'DRAFT_READY',
      'completed',
      'FAILED',
      'failed',
      'cancelled'
    )
  );

-- Ensure one canonical generation record per assignment for idempotent upserts
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'ai_generations_assignment_id_key'
  ) THEN
    ALTER TABLE public.ai_generations
      ADD CONSTRAINT ai_generations_assignment_id_key UNIQUE (assignment_id);
  END IF;
END;
$$;

DROP TRIGGER IF EXISTS trg_ai_generations_updated_at ON public.ai_generations;
CREATE TRIGGER trg_ai_generations_updated_at
  BEFORE UPDATE ON public.ai_generations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
