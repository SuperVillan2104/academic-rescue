/**
 * Server-side AI Provider Adapters (Gemini, Anthropic Claude, OpenAI).
 *
 * Encapsulates real provider HTTP calls, credential validation, rate-limit
 * handling, timeouts, and token usage extraction behind a uniform contract.
 */

export type AIProviderId = 'gemini' | 'anthropic' | 'openai';

export interface ProviderGenerationRequest {
  model: string;
  systemInstruction: string;
  prompt: string;
  temperature?: number;
  expectJson?: boolean;
  maxOutputTokens?: number;
}

export interface ProviderGenerationResult {
  text: string;
  provider: AIProviderId;
  model: string;
  inputTokens: number | null;
  outputTokens: number | null;
}

export interface ProviderValidationResult {
  valid: boolean;
  error?: string;
}

const REQUEST_TIMEOUT_MS = 45_000;

export async function validateProviderCredentials(
  provider: AIProviderId,
  apiKey: string,
): Promise<ProviderValidationResult> {
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    return { valid: false, error: 'API key cannot be empty.' };
  }

  try {
    if (provider === 'gemini') {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(trimmedKey)}`,
        { signal: AbortSignal.timeout(15_000) },
      );
      if (res.ok) return { valid: true };
      const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      return {
        valid: false,
        error: data.error?.message || `Gemini rejected credentials (HTTP ${res.status}).`,
      };
    }

    if (provider === 'anthropic') {
      const res = await fetch('https://api.anthropic.com/v1/models', {
        headers: {
          'x-api-key': trimmedKey,
          'anthropic-version': '2023-06-01',
        },
        signal: AbortSignal.timeout(15_000),
      });
      if (res.ok) return { valid: true };
      const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      return {
        valid: false,
        error: data.error?.message || `Anthropic rejected credentials (HTTP ${res.status}).`,
      };
    }

    if (provider === 'openai') {
      const res = await fetch('https://api.openai.com/v1/models', {
        headers: {
          Authorization: `Bearer ${trimmedKey}`,
        },
        signal: AbortSignal.timeout(15_000),
      });
      if (res.ok) return { valid: true };
      const data = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
      return {
        valid: false,
        error: data.error?.message || `OpenAI rejected credentials (HTTP ${res.status}).`,
      };
    }

    return { valid: false, error: `Unsupported provider: ${provider}` };
  } catch (err: unknown) {
    return {
      valid: false,
      error:
        err instanceof Error
          ? `Validation request failed: ${err.message}`
          : 'Network error validating credentials.',
    };
  }
}

export async function generateWithProvider(
  provider: AIProviderId,
  apiKey: string,
  request: ProviderGenerationRequest,
): Promise<ProviderGenerationResult> {
  if (provider === 'gemini') {
    const generationConfig: Record<string, unknown> = {
      temperature: request.temperature ?? 0.35,
    };
    if (request.expectJson) {
      generationConfig.responseMimeType = 'application/json';
    }
    if (request.maxOutputTokens) {
      generationConfig.maxOutputTokens = request.maxOutputTokens;
    }

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(request.model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: request.systemInstruction }] },
          contents: [{ role: 'user', parts: [{ text: request.prompt }] }],
          generationConfig,
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      },
    );

    const data = (await res.json().catch(() => ({}))) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      promptFeedback?: { blockReason?: string };
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
      error?: { message?: string };
    };

    if (!res.ok) {
      const err = new Error(data.error?.message || `Gemini API error (${res.status})`);
      (err as Error & { status?: number }).status = res.status;
      throw err;
    }

    if (data.promptFeedback?.blockReason) {
      throw new Error(`Gemini blocked response (${data.promptFeedback.blockReason}).`);
    }

    const text =
      data.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? '')
        .join('')
        .trim() ?? '';

    if (!text) {
      throw new Error('Gemini returned an empty response.');
    }

    return {
      text,
      provider,
      model: request.model,
      inputTokens: data.usageMetadata?.promptTokenCount ?? null,
      outputTokens: data.usageMetadata?.candidatesTokenCount ?? null,
    };
  }

  if (provider === 'anthropic') {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: request.model,
        max_tokens: request.maxOutputTokens ?? 4096,
        temperature: request.temperature ?? 0.35,
        system: request.systemInstruction,
        messages: [{ role: 'user', content: request.prompt }],
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    const data = (await res.json().catch(() => ({}))) as {
      content?: Array<{ type?: string; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
      error?: { message?: string };
    };

    if (!res.ok) {
      const err = new Error(data.error?.message || `Anthropic API error (${res.status})`);
      (err as Error & { status?: number }).status = res.status;
      throw err;
    }

    const text =
      data.content
        ?.filter((c) => c.type === 'text')
        .map((c) => c.text ?? '')
        .join('')
        .trim() ?? '';

    if (!text) {
      throw new Error('Anthropic returned an empty response.');
    }

    return {
      text,
      provider,
      model: request.model,
      inputTokens: data.usage?.input_tokens ?? null,
      outputTokens: data.usage?.output_tokens ?? null,
    };
  }

  if (provider === 'openai') {
    const payload: Record<string, unknown> = {
      model: request.model,
      temperature: request.temperature ?? 0.35,
      messages: [
        { role: 'system', content: request.systemInstruction },
        { role: 'user', content: request.prompt },
      ],
    };

    if (request.expectJson) {
      payload.response_format = { type: 'json_object' };
    }
    if (request.maxOutputTokens) {
      payload.max_tokens = request.maxOutputTokens;
    }

    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    const data = (await res.json().catch(() => ({}))) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
      error?: { message?: string };
    };

    if (!res.ok) {
      const err = new Error(data.error?.message || `OpenAI API error (${res.status})`);
      (err as Error & { status?: number }).status = res.status;
      throw err;
    }

    const text = data.choices?.[0]?.message?.content?.trim() ?? '';
    if (!text) {
      throw new Error('OpenAI returned an empty response.');
    }

    return {
      text,
      provider,
      model: request.model,
      inputTokens: data.usage?.prompt_tokens ?? null,
      outputTokens: data.usage?.completion_tokens ?? null,
    };
  }

  throw new Error(`Unsupported provider: ${provider}`);
}
