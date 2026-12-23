---
trigger: always_on
---
# System Architecture & Product Invariants
- Product: **Proactive AI Academic Rescue System** (NOT a generic chatbot or auto-submitter).
- Human-in-the-Loop Mandate: NEVER auto-submit assignments to Google Classroom. Students always review, edit, and manually submit.
- Monorepo Structure (`pnpm workspaces` via `pnpm-workspace.yaml`):
  - `apps/web`: React + TypeScript + Vite + Tailwind CSS + Lucide React + TipTap rich-text editor.
  - `apps/extension`: Chrome Extension Manifest V3 (Vite + TypeScript), lightweight background service worker using `chrome.alarms` and `chrome.notifications`.
  - `packages/shared`: Shared TypeScript interfaces, Zod schemas, and state-machine enums (`@academic-rescue/shared`).
  - `supabase/migrations`: PostgreSQL DDL, RLS policies, triggers, and `pg_cron` jobs.
  - `supabase/functions`: Deno Edge Functions (`sync-classroom`, `deadline-worker`, `generate-rescue`).
- State Machine Separation:
  - Strictly separate `lms_submission_state` (`NEW`, `CREATED`, `TURNED_IN`, `RETURNED`, `RECLAIMED_BY_STUDENT`) from `system_state` (`NO_DUE_DATE`, `UPCOMING`, `PENDING`, `AT_RISK`, `RESCUE_PROCESSING`, `DRAFT_READY`, `UNDER_REVIEW`, `SUBMITTED`, `OVERDUE`, `FAILED`).
