-- =============================================================================
-- OAuth Token Vault RPC Helpers (SECURITY DEFINER, service_role only)
-- =============================================================================
-- Keeps `private` schema unexposed in PostgREST while allowing server-side
-- Edge Functions using `service_role` to read and upsert OAuth tokens safely.
-- =============================================================================

GRANT USAGE ON SCHEMA private TO service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA private TO service_role;

CREATE OR REPLACE FUNCTION public.upsert_oauth_tokens(
  p_account_id uuid,
  p_refresh_token text,
  p_access_token text,
  p_expires_at timestamptz
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $$
BEGIN
  IF NULLIF(p_refresh_token, '') IS NULL
     AND NOT EXISTS (
       SELECT 1 FROM private.oauth_tokens WHERE account_id = p_account_id
     ) THEN
    RAISE EXCEPTION 'Missing refresh_token on initial OAuth connection';
  END IF;

  INSERT INTO private.oauth_tokens (
    account_id,
    refresh_token,
    access_token,
    expires_at,
    updated_at
  )
  VALUES (
    p_account_id,
    COALESCE(NULLIF(p_refresh_token, ''), ''),
    p_access_token,
    p_expires_at,
    now()
  )
  ON CONFLICT (account_id) DO UPDATE SET
    refresh_token = COALESCE(
      NULLIF(EXCLUDED.refresh_token, ''),
      private.oauth_tokens.refresh_token
    ),
    access_token = EXCLUDED.access_token,
    expires_at = EXCLUDED.expires_at,
    updated_at = now();
END;
$$;

CREATE OR REPLACE FUNCTION public.get_oauth_tokens(
  p_account_id uuid
)
RETURNS TABLE (
  refresh_token text,
  access_token text,
  expires_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $$
BEGIN
  RETURN QUERY
  SELECT t.refresh_token, t.access_token, t.expires_at
  FROM private.oauth_tokens AS t
  WHERE t.account_id = p_account_id;
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_oauth_tokens(uuid, text, text, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_oauth_tokens(uuid, text, text, timestamptz)
  TO service_role;

REVOKE ALL ON FUNCTION public.get_oauth_tokens(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_oauth_tokens(uuid)
  TO service_role;
