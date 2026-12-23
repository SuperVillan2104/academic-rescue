-- =============================================================================
-- Overhaul Phase: Structured RescueDocument Storage & Export Tracking
-- =============================================================================
-- Additive, non-destructive migration preserving all existing data.

ALTER TABLE public.ai_generations
  ADD COLUMN IF NOT EXISTS structured_content jsonb,
  ADD COLUMN IF NOT EXISTS deliverable_format text
    CHECK (deliverable_format IS NULL OR deliverable_format IN ('DOCX', 'PDF', 'CODE', 'TEXT'));

ALTER TABLE public.assignments
  ADD COLUMN IF NOT EXISTS last_exported_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_export_format text
    CHECK (last_export_format IS NULL OR last_export_format IN ('DOCX', 'PDF', 'TEXT'));
