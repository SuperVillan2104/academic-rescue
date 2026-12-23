/**
 * AWS Lambda: deadline-worker
 *
 * Triggered every 15 minutes by Amazon EventBridge Scheduler (`rate(15 minutes)`).
 * Replaces Supabase `pg_cron` (which is unsupported on Amplify Gen 3 Postgres).
 */

import {
  jsonResponse,
  verifyCronSecret,
  type LambdaHttpEvent,
  type LambdaHttpResponse,
} from '../shared/http.js';

interface EventBridgeScheduleEvent {
  source?: string;
}

export async function handler(
  event: LambdaHttpEvent & EventBridgeScheduleEvent,
): Promise<LambdaHttpResponse> {
  const isScheduled = event.source === 'eventbridge-scheduler';
  const isAuthorizedHttp = verifyCronSecret(event);

  if (!isScheduled && !isAuthorizedHttp) {
    return jsonResponse(401, { error: 'Unauthorized: scheduled event or x-cron-secret required.' });
  }

  // Production flow once DATABASE_URL is attached:
  // 1. Query active connected_accounts joined with user_preferences.
  // 2. Sync each account via sync-classroom Lambda.
  // 3. Acquire atomic row locks on PENDING assignments entering trigger window:
  //      UPDATE public.assignments SET system_state = 'AT_RISK'
  //      WHERE system_state = 'PENDING' AND rescue_enabled = true AND due_at <= now() + ...
  //      RETURNING id, user_id
  // 4. Invoke generate-rescue Lambda for each locked assignment.
  return jsonResponse(200, {
    success: true,
    processedAccounts: 0,
    syncedAccounts: 0,
    flaggedAtRisk: 0,
    queuedRescues: 0,
    errors: [],
    timestamp: new Date().toISOString(),
  });
}
