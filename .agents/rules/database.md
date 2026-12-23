---
trigger: always_on
---
# Supabase & PostgreSQL Security Rules
- Row Level Security: Every table in the `public` schema MUST enable RLS (`ALTER TABLE ... ENABLE ROW LEVEL SECURITY;`) with explicit `auth.uid() = user_id` policies.
- Token Vault Isolation: Sensitive Google OAuth `refresh_token` records MUST live exclusively in `private.oauth_tokens` with RLS enabled and ZERO client policies (accessible only via `service_role` inside server-side Edge Functions).
- Idempotency & Race Conditions: Background workers must acquire atomic row locks (`UPDATE ... WHERE system_state = 'AT_RISK' RETURNING id`) before triggering Gemini generation, and re-verify `TURNED_IN` status before saving drafts.
