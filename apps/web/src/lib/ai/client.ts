/**
 * Client-side AI Provider, Usage & Rescue Engine proxy.
 *
 * Calls AWS Lambda endpoints authenticated with a short-lived Better Auth JWT.
 * All provider credentials remain encrypted server-side; the browser only
 * receives masked connection metadata and usage summaries.
 */

import type {
  AIProviderId,
  AIUsageMode,
  RescueDocument,
} from '@academic-rescue/shared';
import {
  extractEdgeFunctionError,
  invokeLambda,
  type FunctionErrorPayload,
} from '../backend';

export interface MaskedProviderConnection {
  id: string;
  provider: AIProviderId;
  auth_mode: 'api_key';
  masked_key: string;
  selected_model: string;
  status: 'active' | 'invalid' | 'revoked' | 'rate_limited';
  last_validated_at: string | null;
  last_error: string | null;
}

export interface AIUserPreferencesSummary {
  ai_mode: AIUsageMode;
  preferred_ai_provider: AIProviderId;
  preferred_ai_model: string;
  built_in_monthly_limit: number;
}

export interface AIUsageSummary {
  periodStart: string;
  aiMode: AIUsageMode;
  preferredProvider: AIProviderId;
  preferredModel: string;
  builtInRequests: number;
  builtInLimit: number;
  builtInRemaining: number;
  byokRequests: number;
  totalRequests: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  estimatedCostUsd: number | null;
}

export type SectionRefineAction =
  | 'regenerate_section'
  | 'improve_paragraph'
  | 'expand'
  | 'simplify'
  | 'improve_transitions'
  | 'add_examples';

export async function fetchAISettings(): Promise<{
  connections: MaskedProviderConnection[];
  preferences: AIUserPreferencesSummary;
}> {
  const { data, error } = await invokeLambda<{
    connections?: MaskedProviderConnection[];
    preferences?: AIUserPreferencesSummary;
  }>('ai-provider-settings', { action: 'list' });

  if (error || data?.error) {
    throw new Error(
      await extractEdgeFunctionError(error, data, 'Failed to load AI settings.'),
    );
  }

  return {
    connections: data?.connections ?? [],
    preferences: data?.preferences ?? {
      ai_mode: 'built_in',
      preferred_ai_provider: 'gemini',
      preferred_ai_model: 'gemini-3.5-flash-lite',
      built_in_monthly_limit: 25,
    },
  };
}

export async function connectAIProvider(params: {
  provider: AIProviderId;
  apiKey: string;
  selectedModel: string;
}): Promise<MaskedProviderConnection> {
  const { data, error } = await invokeLambda<{
    connection?: MaskedProviderConnection;
  }>('ai-provider-settings', {
    action: 'connect',
    provider: params.provider,
    apiKey: params.apiKey,
    selectedModel: params.selectedModel,
  });

  if (error || data?.error || !data?.connection) {
    throw new Error(
      await extractEdgeFunctionError(
        error,
        data,
        'Failed to validate and connect AI provider.',
      ),
    );
  }

  return data.connection;
}

export async function saveAIPreferences(params: {
  aiMode: AIUsageMode;
  provider: AIProviderId;
  selectedModel: string;
}): Promise<void> {
  const { data, error } = await invokeLambda<{ success?: boolean }>(
    'ai-provider-settings',
    {
      action: 'set_preferences',
      aiMode: params.aiMode,
      provider: params.provider,
      selectedModel: params.selectedModel,
    },
  );

  if (error || data?.error) {
    throw new Error(
      await extractEdgeFunctionError(error, data, 'Failed to update AI preferences.'),
    );
  }
}

export async function disconnectAIProvider(provider: AIProviderId): Promise<void> {
  const { data, error } = await invokeLambda<{ success?: boolean }>(
    'ai-provider-settings',
    {
      action: 'disconnect',
      provider,
    },
  );

  if (error || data?.error) {
    throw new Error(
      await extractEdgeFunctionError(error, data, 'Failed to disconnect provider.'),
    );
  }
}

export async function fetchAIUsageSummary(): Promise<AIUsageSummary> {
  const { data, error } = await invokeLambda<AIUsageSummary & FunctionErrorPayload>(
    'ai-usage',
    {},
  );

  if (error || data?.error || !data) {
    throw new Error(
      await extractEdgeFunctionError(error, data, 'Failed to load AI usage.'),
    );
  }

  return data;
}

export async function refineDocumentSection(params: {
  assignmentId: string;
  sectionId: string;
  action: SectionRefineAction;
  currentDocument: RescueDocument;
  providerOverride?: AIProviderId;
  modelOverride?: string;
  customInstruction?: string;
}): Promise<RescueDocument> {
  const { data, error } = await invokeLambda<{
    structured_content?: RescueDocument;
  }>('generate-rescue', {
    assignment_id: params.assignmentId,
    mode: 'section_refine',
    section_id: params.sectionId,
    refine_action: params.action,
    current_document: params.currentDocument,
    provider_override: params.providerOverride,
    model_override: params.modelOverride,
    custom_instruction: params.customInstruction,
  });

  if (error || data?.error || !data?.structured_content) {
    throw new Error(
      await extractEdgeFunctionError(error, data, 'Failed to refine section.'),
    );
  }

  return data.structured_content;
}
