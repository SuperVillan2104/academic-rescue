/**
 * Supabase Edge Function: deadline-worker
 *
 * Autonomous 15-minute cron worker that:
 *   1. Authorizes via `service_role` bearer token or `x-cron-secret`.
 *   2. Syncs each active connected account via `sync-classroom`.
 *   3. Identifies `PENDING` assignments entering the user's rescue window.
 *   4. Atomically reserves a rescue credit (`reserve_rescue_credit`) and
 *      triggers `generate-rescue` (or queues a placeholder `ai_generations` row).
 */

import { createClient } from 'npm:@supabase/supabase-js@2';

interface ConnectedAccountRow {
  id: string;
  user_id: string;
}

interface UserPreferenceRow {
  user_id: string;
  global_rescue_enabled: boolean;
  default_rescue_minutes_before: number;
}

interface CourseRow {
  id: string;
}

interface PendingAssignmentRow {
  id: string;
  user_id: string;
  due_at: string;
}

const DEFAULT_RESCUE_WINDOW_MINUTES = 60;
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function isAuthorized(
  req: Request,
  serviceRoleKey: string,
  cronSecret: string | undefined,
): boolean {
  const authHeader = req.headers.get('Authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token === serviceRoleKey) {
      return true;
    }
  }

  const incomingCronSecret = req.headers.get('x-cron-secret');
  if (cronSecret && incomingCronSecret && incomingCronSecret === cronSecret) {
    return true;
  }

  return false;
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const supabaseServiceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const cronSecret = Deno.env.get('CRON_SECRET');

  if (!supabaseUrl || !supabaseServiceRoleKey) {
    return jsonResponse({ error: 'Server configuration error' }, 500);
  }

  if (!isAuthorized(req, supabaseServiceRoleKey, cronSecret)) {
    return jsonResponse({ error: 'Unauthorized' }, 401);
  }

  const supabaseAdmin = createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  let processedAccounts = 0;
  let syncedAccounts = 0;
  let flaggedAtRisk = 0;
  let queuedRescues = 0;
  const errors: string[] = [];

  try {
    const { data: activeAccounts, error: accountsError } = await supabaseAdmin
      .from('connected_accounts')
      .select('id, user_id')
      .eq('status', 'active')
      .returns<ConnectedAccountRow[]>();

    if (accountsError) {
      return jsonResponse(
        { error: `Failed to load active accounts: ${accountsError.message}` },
        500,
      );
    }

    const accounts = activeAccounts ?? [];
    if (accounts.length === 0) {
      return jsonResponse(
        { processedAccounts: 0, syncedAccounts: 0, flaggedAtRisk: 0, queuedRescues: 0, errors: [] },
        200,
      );
    }

    const userIds = Array.from(new Set(accounts.map((a) => a.user_id)));
    const { data: prefsRows } = await supabaseAdmin
      .from('user_preferences')
      .select('user_id, global_rescue_enabled, default_rescue_minutes_before')
      .in('user_id', userIds)
      .returns<UserPreferenceRow[]>();

    const prefsByUserId = new Map<string, UserPreferenceRow>();
    for (const pref of prefsRows ?? []) {
      prefsByUserId.set(pref.user_id, pref);
    }

    const nowMs = Date.now();
    const minDueIso = new Date(nowMs - TWENTY_FOUR_HOURS_MS).toISOString();

    for (const account of accounts) {
      processedAccounts += 1;

      // a. Sync Classroom before evaluating deadline risk
      try {
        const syncRes = await fetch(`${supabaseUrl}/functions/v1/sync-classroom`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${supabaseServiceRoleKey}`,
          },
          body: JSON.stringify({ account_id: account.id }),
        });

        if (!syncRes.ok) {
          const syncText = await syncRes.text();
          errors.push(`sync-classroom failed for account ${account.id}: ${syncText}`);
        } else {
          syncedAccounts += 1;
        }
      } catch (syncErr: unknown) {
        errors.push(
          `sync-classroom error for account ${account.id}: ${
            syncErr instanceof Error ? syncErr.message : 'unknown'
          }`,
        );
      }

      // Check if user has global auto-rescue enabled
      const userPref = prefsByUserId.get(account.user_id);
      if (userPref && !userPref.global_rescue_enabled) {
        continue;
      }

      const windowMinutes =
        userPref?.default_rescue_minutes_before && userPref.default_rescue_minutes_before > 0
          ? userPref.default_rescue_minutes_before
          : DEFAULT_RESCUE_WINDOW_MINUTES;
      const maxDueIso = new Date(nowMs + windowMinutes * 60_000).toISOString();

      // b. Find courses for this connected account, then query PENDING assignments in window
      const { data: accountCourses, error: coursesError } = await supabaseAdmin
        .from('courses')
        .select('id')
        .eq('connected_account_id', account.id)
        .returns<CourseRow[]>();

      if (coursesError) {
        errors.push(`courses query failed for account ${account.id}: ${coursesError.message}`);
        continue;
      }

      const courseIds = (accountCourses ?? []).map((c) => c.id);
      if (courseIds.length === 0) {
        continue;
      }

      const { data: pendingAssignments, error: assignmentsError } = await supabaseAdmin
        .from('assignments')
        .select('id, user_id, due_at')
        .in('course_id', courseIds)
        .eq('system_state', 'PENDING')
        .eq('rescue_enabled', true)
        .not('due_at', 'is', null)
        .lte('due_at', maxDueIso)
        .gt('due_at', minDueIso)
        .returns<PendingAssignmentRow[]>();

      if (assignmentsError) {
        errors.push(
          `assignments query failed for account ${account.id}: ${assignmentsError.message}`,
        );
        continue;
      }

      // c. Atomically reserve credit and queue/trigger rescue
      for (const assignment of pendingAssignments ?? []) {
        const { data: reserved, error: reserveError } = await supabaseAdmin.rpc(
          'reserve_rescue_credit',
          {
            p_user_id: assignment.user_id,
            p_assignment_id: assignment.id,
          },
        );

        if (reserveError) {
          errors.push(
            `reserve_rescue_credit failed for assignment ${assignment.id}: ${reserveError.message}`,
          );
          continue;
        }

        if (reserved !== true) {
          continue;
        }

        flaggedAtRisk += 1;

        // d. Invoke generate-rescue for the reserved assignment
        try {
          const genHeaders: Record<string, string> = {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${supabaseServiceRoleKey}`,
          };
          if (cronSecret) {
            genHeaders['x-cron-secret'] = cronSecret;
          }

          const genRes = await fetch(`${supabaseUrl}/functions/v1/generate-rescue`, {
            method: 'POST',
            headers: genHeaders,
            body: JSON.stringify({
              assignment_id: assignment.id,
            }),
          });

          if (!genRes.ok) {
            const genText = await genRes.text();
            errors.push(`generate-rescue failed for assignment ${assignment.id}: ${genText}`);
          } else {
            queuedRescues += 1;
          }
        } catch (genErr: unknown) {
          errors.push(
            `generate-rescue error for assignment ${assignment.id}: ${
              genErr instanceof Error ? genErr.message : 'unknown'
            }`,
          );
        }
      }
    }

    return jsonResponse(
      {
        processedAccounts,
        syncedAccounts,
        flaggedAtRisk,
        queuedRescues,
        errors,
      },
      200,
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unexpected worker error';
    return jsonResponse(
      {
        error: message,
        processedAccounts,
        syncedAccounts,
        flaggedAtRisk,
        queuedRescues,
        errors,
      },
      500,
    );
  }
});
