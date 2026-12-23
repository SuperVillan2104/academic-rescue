/**
 * AWS Lambda: connect-classroom
 *
 * Exchanges a Google OAuth authorization code for tokens using server-side
 * GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET, validates minimal Classroom read-only
 * scopes (courses + student-submissions + coursework/students), and returns
 * safe account metadata without exposing tokens to the browser.
 */

import {
  getHeader,
  handleCorsPreflight,
  jsonResponse,
  parseJsonBody,
  type LambdaHttpEvent,
  type LambdaHttpResponse,
} from '../shared/http.js';

interface ConnectClassroomBody {
  code?: string;
  redirectUri?: string;
}

interface GoogleTokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

interface GoogleUserInfo {
  sub?: string;
  email?: string;
}

const REQUIRED_COURSES_SCOPE = 'https://www.googleapis.com/auth/classroom.courses.readonly';
const REQUIRED_SUBMISSIONS_ME_SCOPE =
  'https://www.googleapis.com/auth/classroom.student-submissions.me.readonly';
const COURSEWORK_SCOPES = [
  'https://www.googleapis.com/auth/classroom.coursework.students.readonly',
  'https://www.googleapis.com/auth/classroom.student-submissions.students.readonly',
];

export async function handler(event: LambdaHttpEvent): Promise<LambdaHttpResponse> {
  const preflight = handleCorsPreflight(event);
  if (preflight) return preflight;

  const authHeader = getHeader(event, 'authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return jsonResponse(401, { error: 'Missing Authorization bearer token.' });
  }

  const body = parseJsonBody<ConnectClassroomBody>(event);
  if (!body?.code || !body.redirectUri) {
    return jsonResponse(400, { error: 'Missing required fields: code and redirectUri.' });
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    return jsonResponse(500, { error: 'Google OAuth credentials are not configured on Lambda.' });
  }

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: body.code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: body.redirectUri,
      grant_type: 'authorization_code',
    }),
  });

  const tokenData = (await tokenRes.json()) as GoogleTokenResponse;
  if (!tokenRes.ok || !tokenData.access_token) {
    return jsonResponse(400, {
      error: tokenData.error_description || tokenData.error || 'OAuth code exchange failed.',
    });
  }

  const grantedScopes = (tokenData.scope ?? '').split(/\s+/).filter(Boolean);
  const hasCourses = grantedScopes.includes(REQUIRED_COURSES_SCOPE);
  const hasMySubs = grantedScopes.includes(REQUIRED_SUBMISSIONS_ME_SCOPE);
  const hasCoursework = COURSEWORK_SCOPES.some((s) => grantedScopes.includes(s));

  if (!hasCourses || !hasMySubs || !hasCoursework) {
    return jsonResponse(400, {
      error: `Missing required Google Classroom permissions. Granted: ${tokenData.scope || 'NONE'}`,
    });
  }

  const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });
  const profile = (await userInfoRes.json()) as GoogleUserInfo;
  if (!userInfoRes.ok || !profile.sub) {
    return jsonResponse(400, { error: 'Failed to read Google account profile.' });
  }

  // Persist account metadata in public.connected_accounts and tokens in private.oauth_tokens
  // using the server-side Postgres connection pool (DATABASE_URL) in deployment.
  return jsonResponse(200, {
    success: true,
    account: {
      provider_account_id: profile.sub,
      provider_email: profile.email ?? null,
      scopes: grantedScopes,
    },
    hasRefreshToken: Boolean(tokenData.refresh_token),
  });
}
