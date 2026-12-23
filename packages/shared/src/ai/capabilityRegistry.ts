import type { AIProviderId, ModelInfo } from './types';

export const MODEL_CATALOG: readonly ModelInfo[] = [
  // Google Gemini
  {
    id: 'gemini-3.5-flash-lite',
    provider: 'gemini',
    displayName: 'Gemini 3.5 Flash-Lite',
    contextWindow: 1_000_000,
    capabilities: {
      structuredJson: true,
      toolCalling: true,
      longContext: true,
      streaming: true,
      vision: true,
      webSearch: false,
      tokenUsageReporting: true,
    },
    notes: 'Fast, cost-efficient default for structured academic drafting.',
  },
  {
    id: 'gemini-3.6-flash',
    provider: 'gemini',
    displayName: 'Gemini 3.6 Flash',
    contextWindow: 1_000_000,
    capabilities: {
      structuredJson: true,
      toolCalling: true,
      longContext: true,
      streaming: true,
      vision: true,
      webSearch: false,
      tokenUsageReporting: true,
    },
    notes: 'Higher reasoning depth for complex research papers and reports.',
  },
  {
    id: 'gemini-3.8-flash',
    provider: 'gemini',
    displayName: 'Gemini 3.8 Flash',
    contextWindow: 1_000_000,
    capabilities: {
      structuredJson: true,
      toolCalling: true,
      longContext: true,
      streaming: true,
      vision: true,
      webSearch: false,
      tokenUsageReporting: true,
    },
  },
  // Anthropic Claude
  {
    id: 'claude-sonnet-4-20250514',
    provider: 'anthropic',
    displayName: 'Claude Sonnet 4',
    contextWindow: 200_000,
    capabilities: {
      structuredJson: false,
      toolCalling: true,
      longContext: true,
      streaming: true,
      vision: true,
      webSearch: false,
      tokenUsageReporting: true,
    },
    notes: 'Strong analytical prose; JSON enforced via schema prompt + parser.',
  },
  {
    id: 'claude-3-5-haiku-20241022',
    provider: 'anthropic',
    displayName: 'Claude 3.5 Haiku',
    contextWindow: 200_000,
    capabilities: {
      structuredJson: false,
      toolCalling: true,
      longContext: true,
      streaming: true,
      vision: false,
      webSearch: false,
      tokenUsageReporting: true,
    },
  },
  // OpenAI
  {
    id: 'gpt-4.1-mini',
    provider: 'openai',
    displayName: 'GPT-4.1 Mini',
    contextWindow: 1_000_000,
    capabilities: {
      structuredJson: true,
      toolCalling: true,
      longContext: true,
      streaming: true,
      vision: true,
      webSearch: false,
      tokenUsageReporting: true,
    },
  },
  {
    id: 'gpt-4.1',
    provider: 'openai',
    displayName: 'GPT-4.1',
    contextWindow: 1_000_000,
    capabilities: {
      structuredJson: true,
      toolCalling: true,
      longContext: true,
      streaming: true,
      vision: true,
      webSearch: false,
      tokenUsageReporting: true,
    },
  },
  {
    id: 'gpt-4o-mini',
    provider: 'openai',
    displayName: 'GPT-4o Mini',
    contextWindow: 128_000,
    capabilities: {
      structuredJson: true,
      toolCalling: true,
      longContext: false,
      streaming: true,
      vision: true,
      webSearch: false,
      tokenUsageReporting: true,
    },
  },
];

export function listModelsForProvider(provider: AIProviderId): ModelInfo[] {
  return MODEL_CATALOG.filter((m) => m.provider === provider);
}

export function getModelInfo(
  provider: AIProviderId,
  modelId: string,
): ModelInfo | undefined {
  return MODEL_CATALOG.find((m) => m.provider === provider && m.id === modelId);
}

export function getDefaultModelForProvider(provider: AIProviderId): string {
  const first = listModelsForProvider(provider)[0];
  return first ? first.id : 'gemini-3.5-flash-lite';
}
