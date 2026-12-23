/**
 * Supabase Edge Function: connect-classroom
 *
 * Exchanges a Google OAuth2 authorization code for tokens on behalf of an
 * authenticated Supabase user, enforces granular Classroom scope consent,
 * and persists metadata in `public.connected_accounts` while isolating
 * credentials in `private.oauth_tokens`.
 */

import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const REQUIRED_CLASSROOM_SCOPES = [
  'https://www.googleapis.com/auth/classroom.courses.readonly',
  'https://www.googleapis.com/auth/classroom.student-submissions.me.readonly',
] as const;

const COURSEWORK_READ_SCOPES = [
  'https://www.googleapis.com/auth/classroom.coursework.students.readonly',
  'https://www.googleapis.com/auth/classroom.student-submissions.students.readonly',
] as const;

interface ConnectClassroomRequest {
  code?: unknown;
  redirectUri?: unknown;
  providerToken?: unknown;
  providerRefreshToken?: unknown;
}

interface GoogleTokenInfoResponse {
  scope?: string;
  expires_in?: string;
  error?: string;
  error_description?: string;
}

interface GoogleTokenResponse {
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
  scope?: string;
  token_type?: string;
  error?: string;
  error_description?: string;
}

interface GoogleUserInfo {
  sub?: string;
  email?: string;
}

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json',
    },
  });
}

Deno.serve(async (req: Request): Promise<Response> => {
  // 1. Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const supabaseServiceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const googleClientId = Deno.env.get('GOOGLE_CLIENT_ID');
    const googleClientSecret = Deno.env.get('GOOGLE_CLIENT_SECRET');

    if (
      !supabaseUrl ||
      !supabaseAnonKey ||
      !supabaseServiceRoleKey ||
      !googleClientId ||
      !googleClientSecret
    ) {
      return jsonResponse({ error: 'Server configuration error' }, 500);
    }

    // 2. Verify the caller's Supabase user session
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return jsonResponse({ error: 'Missing Authorization header' }, 401);
    }

    const supabaseUserClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: {
        headers: { Authorization: authHeader },
      },
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const {
      data: { user },
      error: authError,
    } = await supabaseUserClient.auth.getUser();

    if (authError || !user) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }

    // 3. Parse and validate request payload
    let payload: ConnectClassroomRequest;
    try {
      payload = (await req.json()) as ConnectClassroomRequest;
    } catch {
      return jsonResponse({ error: 'Invalid JSON body' }, 400);
    }

    const code = typeof payload.code === 'string' ? payload.code.trim() : '';
    const redirectUri =
      typeof payload.redirectUri === 'string' ? payload.redirectUri.trim() : '';
    const providerToken =
      typeof payload.providerToken === 'string' ? payload.providerToken.trim() : '';
    const providerRefreshToken =
      typeof payload.providerRefreshToken === 'string'
        ? payload.providerRefreshToken.trim()
        : '';

    let accessToken = '';
    let refreshToken: string | null = null;
    let scopeString = '';
    let expiresInSeconds: number | null = null;

    if (code && redirectUri) {
      // 4A. Exchange authorization code for Google OAuth tokens
      const tokenParams = new URLSearchParams({
        client_id: googleClientId,
        client_secret: googleClientSecret,
        code,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      });

      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: tokenParams.toString(),
      });

      const tokenData = (await tokenRes.json()) as GoogleTokenResponse;
      console.log('Google token response scope:', tokenData.scope);

      if (!tokenRes.ok || !tokenData.access_token) {
        return jsonResponse(
          {
            error:
              tokenData.error_description ||
              tokenData.error ||
              'Failed to exchange authorization code with Google',
          },
          400,
        );
      }

      accessToken = tokenData.access_token;
      refreshToken = tokenData.refresh_token ?? null;
      scopeString = tokenData.scope ?? '';
      expiresInSeconds = typeof tokenData.expires_in === 'number' ? tokenData.expires_in : null;
    } else if (providerToken) {
      // 4B. Verify Supabase Google OAuth provider_token via Google tokeninfo
      const tokenInfoRes = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(providerToken)}`,
      );
      const tokenInfo = (await tokenInfoRes.json()) as GoogleTokenInfoResponse;

      if (!tokenInfoRes.ok || tokenInfo.error) {
        return jsonResponse(
          {
            error:
              tokenInfo.error_description ||
              tokenInfo.error ||
              'Google access token is invalid or expired.',
            code: 'INVALID_PROVIDER_TOKEN',
          },
          400,
        );
      }

      accessToken = providerToken;
      refreshToken = providerRefreshToken || null;
      scopeString = tokenInfo.scope ?? '';
      const parsedExp = tokenInfo.expires_in ? Number.parseInt(tokenInfo.expires_in, 10) : NaN;
      expiresInSeconds = Number.isFinite(parsedExp) ? parsedExp : 3600;
    } else {
      return jsonResponse(
        { error: 'Missing required credentials: provide (code + redirectUri) or providerToken' },
        400,
      );
    }

    // 5. Check Granular OAuth Consent (courses + my submissions + either coursework read scope)
    const grantedScopes = scopeString
      .split(/\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    const missingScopes: string[] = REQUIRED_CLASSROOM_SCOPES.filter(
      (requiredScope) => !grantedScopes.includes(requiredScope),
    );

    const hasCourseworkAccess = COURSEWORK_READ_SCOPES.some((scope) =>
      grantedScopes.includes(scope),
    );
    if (!hasCourseworkAccess) {
      missingScopes.push(
        'https://www.googleapis.com/auth/classroom.coursework.students.readonly (or classroom.student-submissions.students.readonly)',
      );
    }

    if (missingScopes.length > 0) {
      return jsonResponse(
        {
          error: `Missing required Google Classroom permissions: ${missingScopes.join(', ')}`,
          code: 'MISSING_SCOPES',
        },
        400,
      );
    }

    // 6. Fetch Google account profile (sub & email)
    const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });

    if (!userInfoRes.ok) {
      return jsonResponse({ error: 'Failed to fetch Google user profile' }, 502);
    }

    const profile = (await userInfoRes.json()) as GoogleUserInfo;
    if (!profile.sub) {
      return jsonResponse({ error: 'Google profile did not include a subject identifier' }, 502);
    }

    // 7. Persist account metadata and isolate tokens via service_role admin client
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const { data: accountRow, error: accountError } = await supabaseAdmin
      .from('connected_accounts')
      .upsert(
        {
          user_id: user.id,
          provider: 'google_classroom',
          provider_account_id: profile.sub,
          provider_email: profile.email ?? null,
          scopes: grantedScopes,
          status: 'active',
        },
        {
          onConflict: 'user_id,provider,provider_account_id',
        },
      )
      .select('id, provider_email, scopes')
      .single();

    if (accountError || !accountRow) {
      return jsonResponse({ error: 'Failed to save connected account' }, 500);
    }

    const expiresAt =
      expiresInSeconds !== null
        ? new Date(Date.now() + expiresInSeconds * 1000).toISOString()
        : null;

    const { error: tokenError } = await supabaseAdmin.rpc('upsert_oauth_tokens', {
      p_account_id: accountRow.id,
      p_refresh_token: refreshToken,
      p_access_token: accessToken,
      p_expires_at: expiresAt,
    });

    if (tokenError) {
      if (tokenError.message.includes('Missing refresh_token')) {
        return jsonResponse(
          {
            error:
              'Google did not issue an offline refresh token. Authorize offline Classroom access to enable background deadline monitoring.',
            code: 'MISSING_REFRESH_TOKEN',
          },
          400,
        );
      }
      return jsonResponse(
        { error: `Failed to store OAuth tokens: ${tokenError.message}` },
        500,
      );
    }

    // 8. Return sanitized account summary (never expose tokens)
    return jsonResponse(
      {
        success: true,
        account: {
          id: accountRow.id,
          provider_email: accountRow.provider_email,
          scopes: accountRow.scopes,
        },
      },
      200,
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unexpected server error';
    return jsonResponse({ error: message }, 500);
  }
});
