/**
 * Supabase Edge Function: ai-usage
 *
 * Returns real current-month usage statistics separated by Built-in AI
 * vs BYOK AI, without fabricating cost figures.
 */

import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

interface UsageRow {
  usage_mode: 'built_in' | 'byok';
  provider: string;
  model_name: string;
  input_tokens: number | null;
  output_tokens: number | null;
  estimated_cost_usd: number | null;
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

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const supabaseServiceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceRoleKey) {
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

  const now = new Date();
  const periodStartIso = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0),
  ).toISOString();

  const [prefsRes, usageRes] = await Promise.all([
    supabaseAdmin
      .from('user_preferences')
      .select('ai_mode, preferred_ai_provider, preferred_ai_model, built_in_monthly_limit')
      .eq('user_id', user.id)
      .maybeSingle<{
        ai_mode: 'built_in' | 'byok';
        preferred_ai_provider: string;
        preferred_ai_model: string;
        built_in_monthly_limit: number;
      }>(),
    supabaseAdmin
      .from('ai_usage_records')
      .select('usage_mode, provider, model_name, input_tokens, output_tokens, estimated_cost_usd')
      .eq('user_id', user.id)
      .gte('created_at', periodStartIso)
      .returns<UsageRow[]>(),
  ]);

  const rows = usageRes.data ?? [];
  const builtInLimit = prefsRes.data?.built_in_monthly_limit ?? 25;

  let builtInRequests = 0;
  let byokRequests = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let costSum = 0;
  let hasCostData = false;

  for (const row of rows) {
    if (row.usage_mode === 'built_in') {
      builtInRequests += 1;
    } else {
      byokRequests += 1;
    }
    totalInputTokens += row.input_tokens ?? 0;
    totalOutputTokens += row.output_tokens ?? 0;
    if (typeof row.estimated_cost_usd === 'number') {
      costSum += row.estimated_cost_usd;
      hasCostData = true;
    }
  }

  return jsonResponse(
    {
      periodStart: periodStartIso,
      aiMode: prefsRes.data?.ai_mode ?? 'built_in',
      preferredProvider: prefsRes.data?.preferred_ai_provider ?? 'gemini',
      preferredModel: prefsRes.data?.preferred_ai_model ?? 'gemini-3.5-flash-lite',
      builtInRequests,
      builtInLimit,
      builtInRemaining: Math.max(0, builtInLimit - builtInRequests),
      byokRequests,
      totalRequests: rows.length,
      totalInputTokens,
      totalOutputTokens,
      estimatedCostUsd: hasCostData ? Number(costSum.toFixed(6)) : null,
    },
    200,
  );
});
