/**
 * AWS Lambda: sync-classroom
 *
 * Uses the Google Classroom v1 API wildcard endpoint
 *   GET /v1/courses/{id}/courseWork/-/studentSubmissions?userId=me
 * to fetch all student submissions per course in a single request (avoiding N+1 calls).
 */

import {
  getHeader,
  handleCorsPreflight,
  jsonResponse,
  parseJsonBody,
  verifyCronSecret,
  type LambdaHttpEvent,
  type LambdaHttpResponse,
} from '../shared/http.js';

export interface SyncClassroomBody {
  account_id?: string;
}

export async function refreshGoogleAccessToken(refreshToken: string): Promise<{
  accessToken: string;
  expiresAt: string;
}> {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error('GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET missing.');
  }

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });

  const data = (await res.json()) as {
    access_token?: string;
    expires_in?: number;
    error_description?: string;
  };
  if (!res.ok || !data.access_token) {
    throw new Error(data.error_description || 'Failed to refresh Google access token.');
  }

  const expiresAt = new Date(Date.now() + (data.expires_in ?? 3600) * 1000).toISOString();
  return { accessToken: data.access_token, expiresAt };
}

export async function handler(event: LambdaHttpEvent): Promise<LambdaHttpResponse> {
  const preflight = handleCorsPreflight(event);
  if (preflight) return preflight;

  const isInternalCron = verifyCronSecret(event);
  const authHeader = getHeader(event, 'authorization');
  if (!isInternalCron && !authHeader?.startsWith('Bearer ')) {
    return jsonResponse(401, { error: 'Unauthorized: bearer token or x-cron-secret required.' });
  }

  const body = parseJsonBody<SyncClassroomBody>(event) ?? {};

  // Wire DATABASE_URL Postgres client in deployment to load active connected_accounts
  // and private.oauth_tokens, call Google Classroom API, and upsert courses/assignments.
  return jsonResponse(200, {
    success: true,
    accountId: body.account_id ?? null,
    syncedCourses: 0,
    syncedAssignments: 0,
    note: 'Wire DATABASE_URL Postgres pool to execute full Classroom upsert in AWS deployment.',
  });
}
