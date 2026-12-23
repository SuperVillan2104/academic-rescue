/**
 * AWS Amplify Gen 3 Backend Client for `apps/web`.
 *
 * Uses `@aws-amplifygen3/backend-client-js` with ONLY the public publishable key.
 * All data queries remain strictly gated by PostgreSQL Row Level Security
 * (`(select auth.uid()) = user_id`), and privileged operations (Google Classroom
 * OAuth exchange, sync, Gemini rescue generation) go through AWS Lambda endpoints
 * authenticated with a short-lived JWT minted via `backend.auth.token()`.
 */

import { createClient } from '@aws-amplifygen3/backend-client-js';
import type {
  AIProviderId,
  AIUsageMode,
  LmsSubmissionState,
  QualityReport,
  RescueDeliverableFormat,
  RescueDocument,
  SystemState,
} from '@academic-rescue/shared';

export interface AssignmentMaterialRow {
  type: 'drive_file' | 'youtube_video' | 'link' | 'form';
  title: string | null;
  url: string | null;
  externalId: string | null;
}

export interface ProfileRow {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  timezone: string;
  rescue_credits: number;
  created_at: string;
  updated_at: string;
}

export interface ConnectedAccountRow {
  id: string;
  user_id: string;
  provider: string;
  provider_account_id: string;
  provider_email: string | null;
  scopes: string[];
  status: 'active' | 'revoked' | 'expired' | 'error';
  last_synced_at: string | null;
  created_at: string;
}

export interface CourseRow {
  id: string;
  user_id: string;
  connected_account_id: string | null;
  google_course_id: string;
  name: string;
  section: string | null;
  course_state: 'ACTIVE' | 'ARCHIVED' | 'PROVISIONED' | 'DECLINED' | 'SUSPENDED';
  alternate_link: string | null;
  created_at: string;
  updated_at: string;
}

export interface AssignmentRow {
  id: string;
  user_id: string;
  course_id: string;
  google_coursework_id: string;
  google_submission_id: string | null;
  title: string;
  description: string | null;
  alternate_link: string | null;
  due_at: string | null;
  max_points: number | null;
  materials: AssignmentMaterialRow[];
  lms_submission_state: LmsSubmissionState;
  system_state: SystemState;
  rescue_enabled: boolean;
  risk_reason: string | null;
  last_exported_at: string | null;
  last_export_format: 'DOCX' | 'PDF' | 'TEXT' | null;
  last_synced_at: string;
  created_at: string;
  updated_at: string;
}

export interface AIGenerationRow {
  id: string;
  user_id: string;
  assignment_id: string;
  model_name: string;
  prompt_version: string;
  status: string;
  generated_content: string | null;
  edited_content: string | null;
  structured_content: RescueDocument | null;
  deliverable_format: RescueDeliverableFormat | null;
  provider: string;
  template_id: string;
  quality_report: QualityReport | null;
  input_tokens: number | null;
  output_tokens: number | null;
  citations_needed_count: number;
  error_message: string | null;
  created_at: string;
  completed_at: string | null;
  updated_at: string;
}

export interface AssignmentSourceRow {
  id: string;
  user_id: string;
  assignment_id: string;
  title: string;
  author_or_org: string | null;
  publication_date: string | null;
  url: string | null;
  publisher_domain: string | null;
  extracted_evidence: string | null;
  verification_status: 'verified' | 'partially_verified' | 'user_supplied' | 'not_verified';
  retrieved_at: string;
  created_at: string;
}

export interface UserPreferencesRow {
  user_id: string;
  global_rescue_enabled: boolean;
  default_rescue_minutes_before: number;
  preferred_export_format: 'docx' | 'pdf' | 'markdown';
  academic_level: 'high_school' | 'undergraduate' | 'graduate' | 'doctoral';
  default_citation_style: 'APA' | 'MLA' | 'Chicago' | 'IEEE' | 'Harvard';
  notify_in_app: boolean;
  notify_extension: boolean;
  ai_mode: AIUsageMode;
  preferred_ai_provider: AIProviderId;
  preferred_ai_model: string;
  built_in_monthly_limit: number;
  updated_at: string;
}

export interface AuthUser {
  id: string;
  email: string;
  name?: string | null;
  image?: string | null;
}

export interface BackendSession {
  user: AuthUser;
}

const backendUrl =
  import.meta.env.VITE_AMPLIFY_BACKEND_URL ||
  import.meta.env.VITE_BACKEND_URL ||
  'http://127.0.0.1:4000';

const publishableKey =
  import.meta.env.VITE_AMPLIFY_BACKEND_PUBLISHABLE_KEY ||
  import.meta.env.VITE_BACKEND_PUBLISHABLE_KEY ||
  'hpk_v1.local';

export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || `${backendUrl.replace(/\/$/, '')}/api`;

if (!import.meta.env.VITE_AMPLIFY_BACKEND_URL && import.meta.env.PROD) {
  console.warn(
    'Missing VITE_AMPLIFY_BACKEND_URL or VITE_AMPLIFY_BACKEND_PUBLISHABLE_KEY. Configure apps/web/.env.local.',
  );
}

export const backend = createClient(backendUrl, publishableKey);

export interface FunctionErrorPayload {
  error?: string;
  message?: string;
  code?: string;
}

/**
 * Returns the active Better Auth session projected to a minimal typed shape.
 */
export async function getActiveSession(): Promise<BackendSession | null> {
  try {
    const { data, error } = await backend.auth.getSession();
    if (error || !data?.session?.user) {
      return null;
    }
    const u = data.session.user as unknown as {
      id: string;
      email: string;
      name?: string | null;
      image?: string | null;
    };
    return {
      user: {
        id: u.id,
        email: u.email,
        name: u.name ?? null,
        image: u.image ?? null,
      },
    };
  } catch {
    return null;
  }
}

/**
 * Invokes an AWS Lambda HTTP endpoint with the user's fresh Better Auth JWT.
 */
export async function invokeLambda<T>(
  functionName: string,
  body: Record<string, unknown> = {},
): Promise<{ data: (T & FunctionErrorPayload) | null; error: Error | null }> {
  try {
    const tokenRes = await backend.auth.token();
    const jwt = tokenRes.data?.token;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (jwt) {
      headers.Authorization = `Bearer ${jwt}`;
    }

    const url = `${API_BASE_URL.replace(/\/$/, '')}/${functionName.replace(/^\//, '')}`;
    const response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });

    const text = await response.text();
    let parsed: (T & FunctionErrorPayload) | null = null;
    if (text) {
      try {
        parsed = JSON.parse(text) as T & FunctionErrorPayload;
      } catch {
        parsed = { error: text } as T & FunctionErrorPayload;
      }
    }

    if (!response.ok) {
      const msg =
        parsed?.error ||
        parsed?.message ||
        `HTTP ${response.status} calling ${functionName}`;
      return { data: parsed, error: new Error(msg) };
    }

    return { data: parsed, error: null };
  } catch (err) {
    return {
      data: null,
      error: err instanceof Error ? err : new Error(`Failed to call ${functionName}`),
    };
  }
}

/**
 * Validates that an external link belongs to Google Classroom before opening.
 */
export function isValidGoogleClassroomUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'classroom.google.com' ||
        parsed.hostname.endsWith('.classroom.google.com'))
    );
  } catch {
    return false;
  }
}

interface EdgeFunctionErrorLike {
  message?: string;
  context?: Response;
}

/**
 * Extracts the exact error message from a Lambda / function invocation failure,
 * reading JSON or plain-text bodies from `error.context` if present.
 */
export async function extractEdgeFunctionError(
  error: unknown,
  data: FunctionErrorPayload | null,
  fallback: string,
): Promise<string> {
  if (data?.error) {
    return data.error;
  }

  if (error && typeof error === 'object') {
    const errObj = error as EdgeFunctionErrorLike;
    const response = errObj.context;

    if (response && typeof response.text === 'function') {
      try {
        const rawText =
          typeof response.clone === 'function'
            ? await response.clone().text()
            : await response.text();

        if (rawText) {
          try {
            const parsed = JSON.parse(rawText) as FunctionErrorPayload | null;
            if (parsed?.error) {
              return parsed.error;
            }
            if (parsed?.message) {
              return parsed.message;
            }
          } catch {
            return `HTTP ${response.status}: ${rawText}`;
          }
          return `HTTP ${response.status}: ${rawText}`;
        }
      } catch {
        // Response stream unavailable or already consumed; fall through.
      }
    }

    if (errObj.message) {
      return errObj.message;
    }
  }

  return fallback;
}
