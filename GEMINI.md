# AI Academic Rescue System — Engineering & Architecture Rules

## 1. Product Core & Non-Negotiables
- This is a **Proactive AI Academic Rescue System**, NOT a generic chatbot or auto-submitter.
- NEVER auto-submit assignments to Google Classroom. Students always review, edit, and manually submit.
- NEVER expose `GEMINI_API_KEY`, `GOOGLE_CLIENT_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, or OAuth `refresh_token` values in `apps/web` or `apps/extension`.

## 2. Monorepo Structure
- `apps/web`: React + TypeScript + Vite + Tailwind CSS + Lucide React + TipTap rich-text editor.
- `apps/extension`: Chrome Extension Manifest V3 (Vite + TypeScript), lightweight background service worker using `chrome.alarms` and `chrome.notifications`.
- `packages/shared`: Shared TypeScript interfaces, Zod schemas, and state-machine enums (`@academic-rescue/shared`).
- `supabase/migrations`: PostgreSQL DDL, RLS policies, triggers, and `pg_cron` jobs.
- `supabase/functions`: Deno Edge Functions (`sync-classroom`, `deadline-worker`, `generate-rescue`).

## 3. Database & Security Invariants (Supabase)
- Every table in `public` MUST enable Row Level Security (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY;`) with explicit `auth.uid() = user_id` policies.
- Sensitive Google OAuth `refresh_token` records MUST live exclusively in `private.oauth_tokens` with RLS enabled and ZERO client policies (accessible only via `service_role` inside Edge Functions).
- Separate `lms_submission_state` (`NEW`, `CREATED`, `TURNED_IN`, `RETURNED`, `RECLAIMED_BY_STUDENT`) from `system_state` (`NO_DUE_DATE`, `UPCOMING`, `PENDING`, `AT_RISK`, `RESCUE_PROCESSING`, `DRAFT_READY`, `UNDER_REVIEW`, `SUBMITTED`, `OVERDUE`, `FAILED`).

## 4. Coding & Interview-Readiness Standards
- Use strict TypeScript (`strict: true`); avoid `any`.
- Whenever generating or modifying code, briefly explain:
  1. **Why** this file/pattern exists in the architecture.
  2. **What** edge case or failure mode it prevents.