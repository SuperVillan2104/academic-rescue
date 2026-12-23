/**
 * Google OAuth2 helpers for AWS Amplify Gen 3 Better Auth:
 *   1. Primary sign-in (`signInWithGoogle`) via `backend.auth.signIn.social({ provider: 'google' })`
 *   2. Explicit Google Classroom authorization (`buildGoogleClassroomAuthUrl`)
 *      for connecting Classroom or linking a secondary university `@edu` account.
 *
 * Keeps Classroom read-only scopes minimal (excluding `drive.readonly`) and
 * binds authorization-code flows to a `sessionStorage` CSRF token.
 */

import { backend } from './backend';

const OAUTH_STATE_STORAGE_KEY = 'academic_rescue_google_oauth_state';
const OAUTH_RETURN_TO_STORAGE_KEY = 'academic_rescue_google_oauth_return_to';
const LOGIN_NEXT_STORAGE_KEY = 'academic_rescue_login_next';

export const GOOGLE_CLASSROOM_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/classroom.courses.readonly',
  'https://www.googleapis.com/auth/classroom.coursework.students.readonly',
  'https://www.googleapis.com/auth/classroom.student-submissions.me.readonly',
].join(' ');

function generateCsrfState(): string {
  const bytes = new Uint8Array(24);
  window.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function getGoogleOAuthRedirectUri(): string {
  return `${window.location.origin}/auth/callback`;
}

/**
 * Primary one-click sign-in via AWS Amplify Gen 3 managed Better Auth (Google).
 * After redirect back to `/auth/callback`, the app automatically connects/syncs
 * Google Classroom when credentials are present or guides the user cleanly.
 */
export async function signInWithGoogle(nextPath?: string): Promise<void> {
  if (nextPath && nextPath.startsWith('/')) {
    window.sessionStorage.setItem(LOGIN_NEXT_STORAGE_KEY, nextPath);
  } else {
    window.sessionStorage.removeItem(LOGIN_NEXT_STORAGE_KEY);
  }

  const { data, error } = await backend.auth.signIn.social({
    provider: 'google',
    callbackURL: getGoogleOAuthRedirectUri(),
  });

  if (error) {
    throw new Error(error.message || 'Google sign-in failed.');
  }

  if (data?.url) {
    window.location.assign(data.url);
    return;
  }

  throw new Error('Google sign-in did not return an authorization URL.');
}

export function consumeLoginNextPath(): string {
  const next = window.sessionStorage.getItem(LOGIN_NEXT_STORAGE_KEY);
  window.sessionStorage.removeItem(LOGIN_NEXT_STORAGE_KEY);
  return next && next.startsWith('/') ? next : '/dashboard';
}

/**
 * Builds a direct Google OAuth2 authorization code URL for explicitly
 * connecting Google Classroom (or linking a secondary university `@edu` account)
 * while preserving the active Amplify Gen 3 user session.
 */
export function buildGoogleClassroomAuthUrl(options?: {
  selectAccount?: boolean;
  returnTo?: string;
}): string {
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
  if (!clientId) {
    throw new Error('VITE_GOOGLE_CLIENT_ID is not configured.');
  }

  const state = generateCsrfState();
  window.sessionStorage.setItem(OAUTH_STATE_STORAGE_KEY, state);
  if (options?.returnTo) {
    window.sessionStorage.setItem(OAUTH_RETURN_TO_STORAGE_KEY, options.returnTo);
  } else {
    window.sessionStorage.removeItem(OAUTH_RETURN_TO_STORAGE_KEY);
  }

  const prompt = options?.selectAccount ? 'select_account consent' : 'consent';

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: getGoogleOAuthRedirectUri(),
    response_type: 'code',
    access_type: 'offline',
    prompt,
    include_granted_scopes: 'true',
    scope: GOOGLE_CLASSROOM_SCOPES,
    state,
  });

  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

/**
 * Validates the `state` returned in the OAuth callback against `sessionStorage`
 * and consumes it immediately to prevent replay attacks.
 */
export function verifyAndConsumeOAuthState(returnedState: string | null): {
  valid: boolean;
  returnTo: string;
} {
  const expectedState = window.sessionStorage.getItem(OAUTH_STATE_STORAGE_KEY);
  const returnTo =
    window.sessionStorage.getItem(OAUTH_RETURN_TO_STORAGE_KEY) || '/dashboard';

  window.sessionStorage.removeItem(OAUTH_STATE_STORAGE_KEY);
  window.sessionStorage.removeItem(OAUTH_RETURN_TO_STORAGE_KEY);

  if (!expectedState || !returnedState) {
    return { valid: false, returnTo };
  }

  return {
    valid: expectedState === returnedState,
    returnTo,
  };
}
