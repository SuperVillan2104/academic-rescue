/**
 * Supabase Edge Function: ai-provider-settings
 *
 * Manages BYOK AI provider connections (validate -> AES-256-GCM encrypt -> persist)
 * and user AI mode / preferred model preferences. Never returns plaintext API keys.
 */

import { createClient } from 'npm:@supabase/supabase-js@2';
import { encryptSecret, maskApiKey } from '../_shared/crypto.ts';
import {
  validateProviderCredentials,
  type AIProviderId,
} from '../_shared/providers.ts';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const VALID_PROVIDERS: ReadonlySet<string> = new Set(['gemini', 'anthropic', 'openai']);
const VALIDATION_COOLDOWN_MS = 4000;

interface ProviderSettingsRequest {
  action?: unknown;
  provider?: unknown;
  apiKey?: unknown;
  selectedModel?: unknown;
  aiMode?: unknown;
}

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const supabaseServiceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const encryptionSecret =
    Deno.env.get('AI_ENCRYPTION_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceRoleKey || !encryptionSecret) {
    return jsonResponse({ error: 'Server configuration error' }, 500);
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader) {
    return jsonResponse({ error: 'Unauthorized' }, 401);
  }

  const supabaseUser = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const {
    data: { user },
    error: authError,
  } = await supabaseUser.auth.getUser();

  if (authError || !user) {
    return jsonResponse({ error: 'Unauthorized' }, 401);
  }

  const supabaseAdmin = createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let body: ProviderSettingsRequest;
  try {
    body = (await req.json()) as ProviderSettingsRequest;
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }

  const action = typeof body.action === 'string' ? body.action.trim() : '';

  if (action === 'list') {
    const [connectionsRes, prefsRes] = await Promise.all([
      supabaseAdmin
        .from('ai_provider_connections')
        .select('id, provider, auth_mode, masked_key, selected_model, status, last_validated_at, last_error, created_at')
        .eq('user_id', user.id)
        .order('created_at', { ascending: true }),
      supabaseAdmin
        .from('user_preferences')
        .select('ai_mode, preferred_ai_provider, preferred_ai_model, built_in_monthly_limit')
        .eq('user_id', user.id)
        .maybeSingle(),
    ]);

    return jsonResponse(
      {
        connections: connectionsRes.data ?? [],
        preferences: prefsRes.data ?? {
          ai_mode: 'built_in',
          preferred_ai_provider: 'gemini',
          preferred_ai_model: 'gemini-3.5-flash-lite',
          built_in_monthly_limit: 25,
        },
      },
      200,
    );
  }

  if (action === 'connect') {
    const provider = typeof body.provider === 'string' ? body.provider.trim() : '';
    const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
    const selectedModel =
      typeof body.selectedModel === 'string' ? body.selectedModel.trim() : '';

    if (!VALID_PROVIDERS.has(provider) || !apiKey || !selectedModel) {
      return jsonResponse(
        { error: 'Missing or invalid provider, apiKey, or selectedModel' },
        400,
      );
    }

    // Rate-limit rapid validation attempts
    const { data: existingConn } = await supabaseAdmin
      .from('ai_provider_connections')
      .select('id, last_validated_at')
      .eq('user_id', user.id)
      .eq('provider', provider)
      .maybeSingle<{ id: string; last_validated_at: string | null }>();

    if (existingConn?.last_validated_at) {
      const elapsed = Date.now() - new Date(existingConn.last_validated_at).getTime();
      if (elapsed < VALIDATION_COOLDOWN_MS) {
        return jsonResponse(
          { error: 'Please wait a few seconds before re-validating credentials.' },
          429,
        );
      }
    }

    const validation = await validateProviderCredentials(provider as AIProviderId, apiKey);
    if (!validation.valid) {
      return jsonResponse(
        { error: validation.error || 'Provider rejected API credentials.' },
        400,
      );
    }

    const encrypted = await encryptSecret(apiKey, encryptionSecret);
    const masked = maskApiKey(apiKey);
    const nowIso = new Date().toISOString();

    const { data: connRow, error: connError } = await supabaseAdmin
      .from('ai_provider_connections')
      .upsert(
        {
          user_id: user.id,
          provider,
          auth_mode: 'api_key',
          masked_key: masked,
          selected_model: selectedModel,
          status: 'active',
          last_validated_at: nowIso,
          last_error: null,
        },
        { onConflict: 'user_id,provider' },
      )
      .select('id, provider, masked_key, selected_model, status, last_validated_at')
      .single();

    if (connError || !connRow) {
      return jsonResponse({ error: 'Failed to save provider connection.' }, 500);
    }

    const { error: secretError } = await supabaseAdmin.rpc('upsert_ai_provider_secret', {
      p_connection_id: connRow.id,
      p_encrypted_api_key: encrypted,
    });

    if (secretError) {
      return jsonResponse({ error: 'Failed to store encrypted provider secret.' }, 500);
    }

    return jsonResponse({ success: true, connection: connRow }, 200);
  }

  if (action === 'set_preferences') {
    const aiMode = body.aiMode === 'byok' ? 'byok' : 'built_in';
    const provider = typeof body.provider === 'string' ? body.provider.trim() : 'gemini';
    const selectedModel =
      typeof body.selectedModel === 'string'
        ? body.selectedModel.trim()
        : 'gemini-3.5-flash-lite';

    if (!VALID_PROVIDERS.has(provider)) {
      return jsonResponse({ error: 'Invalid provider.' }, 400);
    }

    if (aiMode === 'byok') {
      const { data: activeConn } = await supabaseAdmin
        .from('ai_provider_connections')
        .select('id')
        .eq('user_id', user.id)
        .eq('provider', provider)
        .eq('status', 'active')
        .maybeSingle();

      if (!activeConn) {
        return jsonResponse(
          { error: `Connect a valid ${provider} API key before switching to BYOK for ${provider}.` },
          400,
        );
      }

      await supabaseAdmin
        .from('ai_provider_connections')
        .update({ selected_model: selectedModel })
        .eq('id', activeConn.id);
    }

    const { error: prefError } = await supabaseAdmin
      .from('user_preferences')
      .update({
        ai_mode: aiMode,
        preferred_ai_provider: provider,
        preferred_ai_model: selectedModel,
      })
      .eq('user_id', user.id);

    if (prefError) {
      return jsonResponse({ error: `Failed to update preferences: ${prefError.message}` }, 500);
    }

    return jsonResponse({ success: true }, 200);
  }

  if (action === 'disconnect') {
    const provider = typeof body.provider === 'string' ? body.provider.trim() : '';
    if (!VALID_PROVIDERS.has(provider)) {
      return jsonResponse({ error: 'Invalid provider.' }, 400);
    }

    const { error: delError } = await supabaseAdmin
      .from('ai_provider_connections')
      .delete()
      .eq('user_id', user.id)
      .eq('provider', provider);

    if (delError) {
      return jsonResponse({ error: `Failed to disconnect provider: ${delError.message}` }, 500);
    }

    return jsonResponse({ success: true }, 200);
  }

  return jsonResponse({ error: `Unsupported action: ${action}` }, 400);
});
