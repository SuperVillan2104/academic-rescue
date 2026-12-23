-- Add normalized materials metadata column to public.assignments
ALTER TABLE public.assignments
  ADD COLUMN IF NOT EXISTS materials jsonb NOT NULL DEFAULT '[]'::jsonb;
