/**
 * Supabase client for `@academic-rescue/extension` backed by `chrome.storage.local`.
 *
 * Uses ONLY the public anon key (`VITE_SUPABASE_ANON_KEY`) and persists
 * sessions across popup closes and content scripts via `chrome.storage.local`.
 */

import { createClient, type SupportedStorage } from '@supabase/supabase-js';
import type { LmsSubmissionState, SystemState } from '@academic-rescue/shared';

export const AUTH_STORAGE_KEY = 'sb-fccvbagnkradlxrorhoo-auth-token';
export const WEB_APP_ORIGIN = 'http://localhost:5173';

export interface ExtensionDatabase {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          email: string;
          full_name: string | null;
          rescue_credits: number;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      connected_accounts: {
        Row: {
          id: string;
          user_id: string;
          provider_email: string | null;
          status: 'active' | 'revoked' | 'expired' | 'error';
          last_synced_at: string | null;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      courses: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          section: string | null;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      assignments: {
        Row: {
          id: string;
          user_id: string;
          course_id: string;
          google_coursework_id: string;
          title: string;
          alternate_link: string | null;
          due_at: string | null;
          lms_submission_state: LmsSubmissionState;
          system_state: SystemState;
          rescue_enabled: boolean;
        };
        Insert: never;
        Update: {
          system_state?: SystemState;
        };
        Relationships: [];
      };
      ai_generations: {
        Row: {
          id: string;
          assignment_id: string;
          status: string;
          generated_content: string | null;
          edited_content: string | null;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

const chromeStorageAdapter: SupportedStorage = {
  async getItem(key: string): Promise<string | null> {
    const result = await chrome.storage.local.get(key);
    const value = result[key];
    return typeof value === 'string' ? value : null;
  },
  async setItem(key: string, value: string): Promise<void> {
    await chrome.storage.local.set({ [key]: value });
  },
  async removeItem(key: string): Promise<void> {
    await chrome.storage.local.remove(key);
  },
};

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const supabase = createClient<ExtensionDatabase>(
  supabaseUrl || 'https://fccvbagnkradlxrorhoo.supabase.co',
  supabaseAnonKey || 'placeholder-anon-key',
  {
    auth: {
      storageKey: AUTH_STORAGE_KEY,
      storage: chromeStorageAdapter,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  },
);

export interface FunctionErrorPayload {
  error?: string;
  message?: string;
}

interface EdgeFunctionErrorLike {
  message?: string;
  context?: Response;
}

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
            if (parsed?.error) return parsed.error;
            if (parsed?.message) return parsed.message;
          } catch {
            return `HTTP ${response.status}: ${rawText}`;
          }
          return `HTTP ${response.status}: ${rawText}`;
        }
      } catch {
        // Ignore stream read failures
      }
    }

    if (errObj.message) {
      return errObj.message;
    }
  }

  return fallback;
}
