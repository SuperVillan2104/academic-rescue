# Academic Rescue — Project Status

Last Updated: 2026-12-11

## Completed Work
- **Authentication Overhaul**: Removed email/password login & signup; `/signup` redirects to `/login`; `LoginPage.tsx` has a single `"Continue with Google"` CTA (`supabase.auth.signInWithOAuth`).
- **Automatic & Secondary Classroom Linking**: `OAuthCallbackPage.tsx` handles both Supabase Google OAuth provider tokens and secondary account-linking authorization codes (`prompt=select_account consent`), with non-blocking initial sync and clear recovery UI if offline refresh tokens are missing. `connect-classroom` supports both `providerToken` and `code + redirectUri`.
- **Settings Page**: Created `SettingsPage.tsx` (`/settings`) with `"Link Another Classroom Account"`, connected account management (Sync / Disconnect without dropping primary login session), and `user_preferences` editor.
- **Dark Editorial UI Overhaul**: Redesigned `LandingPage.tsx`, `LoginPage.tsx`, `OAuthCallbackPage.tsx`, `DashboardPage.tsx`, `WorkspacePage.tsx`, and `SettingsPage.tsx` using `#09090B` / `#111114` / `#18181B` / `#D4FF33` / `#8B5CF6`, `JetBrains Mono` for countdowns/numbers, and Lucide icons (`strokeWidth={1.75}`).
- **Dashboard Upgrade**: Urgency sorting, isolated 60s `LiveCountdown` ticker, working status tabs (`All`, `Needs Rescue`, `Drafts Ready`, `Submitted`), course filter pills, real KPIs, `Sync Now` feedback, and `Practice Draft` mode for submitted assignments.
- **Structured AI Generation & Real Exports**: Upgraded `generate-rescue` to output validated `RescueDocument` JSON (`structured_content`), added `documentExport.ts` (`docx` + `jspdf` + `sanitizeExportFilename`), and rebuilt `WorkspacePage.tsx` with Preview, structured Edit Mode, Format Selector (`DOCX` / `PDF` / `Copy Text`), and `"Download & Open Classroom Submission"`.
- **Automated Tests**: Added `apps/web/src/__tests__/core.test.ts` (10 Vitest unit tests covering `RescueDocument` validation, `.docx` PK zip generation, multi-page `.pdf` generation, filename sanitization, urgency sorting, countdowns, and Classroom URL validation).

## Pending / External Configuration
- Push migration `20261211000001_structured_rescue_documents.sql` to remote Supabase (`supabase db push --remote --yes`).
- Deploy updated Edge Functions (`connect-classroom`, `generate-rescue`) to remote Supabase.
- Ensure Google provider is enabled in Supabase Dashboard (`Authentication -> Providers -> Google`) with `http://localhost:5173/auth/callback` in Redirect URLs for `signInWithOAuth({ provider: 'google' })`.

## Changed Database Structures
- `supabase/migrations/20261211000001_structured_rescue_documents.sql`:
  - `public.ai_generations`: added `structured_content jsonb`, `deliverable_format text` (`DOCX | PDF | CODE | TEXT`).
  - `public.assignments`: added `last_exported_at timestamptz`, `last_export_format text` (`DOCX | PDF | TEXT`).

## New Environment Variables
- Optional: `GEMINI_MODEL` in Supabase Edge Function secrets (defaults to `gemini-3.5-flash-lite` with fallback to `gemini-3.6-flash` and `gemini-3.8-flash`).

## Test Results
- `apps/web` Vitest (`core.test.ts`): 10 passed, 0 failed.
- Typecheck & builds: verifying after final edit.
