/**
 * Typed Supabase browser client for `apps/web`.
 *
 * Uses ONLY the public anon key (`VITE_SUPABASE_ANON_KEY`) so all queries
 * remain strictly gated by PostgreSQL Row Level Security (`auth.uid() = user_id`).
 */

import { createClient } from '@supabase/supabase-js';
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

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          email: string;
          full_name: string | null;
          avatar_url: string | null;
          timezone: string;
          rescue_credits: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          email: string;
          full_name?: string | null;
          avatar_url?: string | null;
          timezone?: string;
          rescue_credits?: number;
        };
        Update: {
          full_name?: string | null;
          avatar_url?: string | null;
          timezone?: string;
        };
        Relationships: [];
      };
      connected_accounts: {
        Row: {
          id: string;
          user_id: string;
          provider: string;
          provider_account_id: string;
          provider_email: string | null;
          scopes: string[];
          status: 'active' | 'revoked' | 'expired' | 'error';
          last_synced_at: string | null;
          created_at: string;
        };
        Insert: {
          user_id: string;
          provider?: string;
          provider_account_id: string;
          provider_email?: string | null;
          scopes?: string[];
          status?: 'active' | 'revoked' | 'expired' | 'error';
        };
        Update: {
          status?: 'active' | 'revoked' | 'expired' | 'error';
          last_synced_at?: string | null;
        };
        Relationships: [];
      };
      courses: {
        Row: {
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
        };
        Insert: {
          user_id: string;
          google_course_id: string;
          name: string;
          section?: string | null;
        };
        Update: {
          name?: string;
          section?: string | null;
        };
        Relationships: [];
      };
      assignments: {
        Row: {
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
        };
        Insert: {
          user_id: string;
          course_id: string;
          google_coursework_id: string;
          title: string;
          rescue_enabled?: boolean;
        };
        Update: {
          rescue_enabled?: boolean;
          system_state?: SystemState;
          last_exported_at?: string | null;
          last_export_format?: 'DOCX' | 'PDF' | 'TEXT' | null;
        };
        Relationships: [
          {
            foreignKeyName: 'assignments_course_id_fkey';
            columns: ['course_id'];
            isOneToOne: false;
            referencedRelation: 'courses';
            referencedColumns: ['id'];
          },
        ];
      };
      ai_generations: {
        Row: {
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
        };
        Insert: {
          user_id: string;
          assignment_id: string;
          model_name: string;
          prompt_version: string;
          status?: string;
          generated_content?: string | null;
          edited_content?: string | null;
        };
        Update: {
          edited_content?: string | null;
          generated_content?: string | null;
          structured_content?: RescueDocument | null;
          deliverable_format?: RescueDeliverableFormat | null;
          template_id?: string;
          quality_report?: QualityReport | null;
          status?: string;
        };
        Relationships: [];
      };
      assignment_sources: {
        Row: {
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
        };
        Insert: {
          user_id: string;
          assignment_id: string;
          title: string;
          author_or_org?: string | null;
          publication_date?: string | null;
          url?: string | null;
          publisher_domain?: string | null;
          extracted_evidence?: string | null;
          verification_status?: 'verified' | 'partially_verified' | 'user_supplied' | 'not_verified';
        };
        Update: {
          title?: string;
          author_or_org?: string | null;
          url?: string | null;
          extracted_evidence?: string | null;
        };
        Relationships: [];
      };
      user_preferences: {
        Row: {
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
        };
        Insert: {
          user_id: string;
          global_rescue_enabled?: boolean;
          default_rescue_minutes_before?: number;
          preferred_export_format?: 'docx' | 'pdf' | 'markdown';
          academic_level?: 'high_school' | 'undergraduate' | 'graduate' | 'doctoral';
          default_citation_style?: 'APA' | 'MLA' | 'Chicago' | 'IEEE' | 'Harvard';
          notify_in_app?: boolean;
          notify_extension?: boolean;
        };
        Update: {
          global_rescue_enabled?: boolean;
          default_rescue_minutes_before?: number;
          preferred_export_format?: 'docx' | 'pdf' | 'markdown';
          academic_level?: 'high_school' | 'undergraduate' | 'graduate' | 'doctoral';
          default_citation_style?: 'APA' | 'MLA' | 'Chicago' | 'IEEE' | 'Harvard';
          notify_in_app?: boolean;
          notify_extension?: boolean;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  // Surface a clear diagnostic in dev without crashing module evaluation
  console.warn(
    'Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY. Configure apps/web/.env.local.',
  );
}

export const supabase = createClient<Database>(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabaseAnonKey || 'placeholder-anon-key',
);

export interface FunctionErrorPayload {
  error?: string;
  message?: string;
  code?: string;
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
 * Extracts the exact error message from a Supabase `functions.invoke` failure,
 * reading JSON or plain-text bodies from `error.context` before falling back.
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
