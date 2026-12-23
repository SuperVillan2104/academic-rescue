import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  LayoutDashboard,
  Loader2,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import type { SystemState } from '@academic-rescue/shared';
import {
  extractEdgeFunctionError,
  supabase,
  WEB_APP_ORIGIN,
  type ExtensionDatabase,
  type FunctionErrorPayload,
} from '../lib/supabase';

type ConnectedAccountRow = ExtensionDatabase['public']['Tables']['connected_accounts']['Row'];
type AssignmentRow = ExtensionDatabase['public']['Tables']['assignments']['Row'];
type CourseRow = ExtensionDatabase['public']['Tables']['courses']['Row'];

type PopupAuthStatus = 'loading' | 'unauthenticated' | 'expired' | 'authenticated';

const STATE_PILLS: Record<SystemState, { label: string; className: string }> = {
  NO_DUE_DATE: { label: 'No Due Date', className: 'border-[#E4E0D8] bg-[#F3F0EA] text-[#52525B]' },
  UPCOMING: { label: 'Upcoming', className: 'border-[#E4E0D8] bg-[#F3F0EA] text-[#16161A]' },
  PENDING: { label: 'Pending', className: 'border-amber-200 bg-amber-50 text-amber-800' },
  AT_RISK: { label: 'At Risk', className: 'border-rose-200 bg-rose-50 text-rose-700' },
  RESCUE_PROCESSING: { label: 'Drafting', className: 'border-violet-200 bg-violet-50 text-[#6D28D9]' },
  DRAFT_READY: { label: 'Draft Ready', className: 'border-violet-200 bg-violet-50 text-[#6D28D9]' },
  UNDER_REVIEW: { label: 'In Review', className: 'border-violet-200 bg-violet-50 text-[#6D28D9]' },
  SUBMITTED: { label: 'Submitted', className: 'border-emerald-200 bg-emerald-50 text-emerald-700' },
  OVERDUE: { label: 'Overdue', className: 'border-rose-200 bg-rose-50 text-rose-700' },
  FAILED: { label: 'Retry', className: 'border-rose-200 bg-rose-50 text-rose-700' },
};

function openUrlInTab(url: string): void {
  void chrome.tabs.create({ url });
}

function formatCompactCountdown(dueAt: string | null): string {
  if (!dueAt) return 'No due date';
  const diffMs = new Date(dueAt).getTime() - Date.now();
  if (diffMs <= 0) {
    const hrs = Math.max(1, Math.floor(Math.abs(diffMs) / 3_600_000));
    return `Expired ${hrs}h ago`;
  }
  const mins = Math.floor(diffMs / 60_000);
  const days = Math.floor(mins / (60 * 24));
  const hrs = Math.floor((mins % (60 * 24)) / 60);
  if (days > 0) return `${days}d ${hrs}h left`;
  if (hrs > 0) return `${hrs}h ${mins % 60}m left`;
  return `${Math.max(1, mins)}m left`;
}

export function Popup() {
  const [authStatus, setAuthStatus] = useState<PopupAuthStatus>('loading');
  const [accounts, setAccounts] = useState<ConnectedAccountRow[]>([]);
  const [assignments, setAssignments] = useState<AssignmentRow[]>([]);
  const [courseMap, setCourseMap] = useState<Map<string, CourseRow>>(new Map());
  const [syncing, setSyncing] = useState(false);
  const [rescuingId, setRescuingId] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(() => !navigator.onLine);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadPopupData = useCallback(async () => {
    setErrorMessage(null);

    if (!navigator.onLine) {
      setIsOffline(true);
      setAuthStatus('authenticated');
      return;
    }
    setIsOffline(false);

    try {
      const {
        data: { session },
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) {
        setAuthStatus('expired');
        setErrorMessage('Your session expired. Sign in again to continue.');
        return;
      }

      if (!session?.user) {
        setAuthStatus('unauthenticated');
        setAccounts([]);
        setAssignments([]);
        return;
      }

      // Verify JWT is still accepted server-side
      const { error: userError } = await supabase.auth.getUser();
      if (userError) {
        setAuthStatus('expired');
        setErrorMessage('Your session expired. Sign in again on Academic Rescue.');
        return;
      }

      setAuthStatus('authenticated');

      const [accountsRes, coursesRes, assignmentsRes] = await Promise.all([
        supabase
          .from('connected_accounts')
          .select('id, user_id, provider_email, status, last_synced_at')
          .eq('user_id', session.user.id),
        supabase.from('courses').select('*').eq('user_id', session.user.id),
        supabase
          .from('assignments')
          .select('*')
          .eq('user_id', session.user.id)
          .neq('system_state', 'SUBMITTED')
          .order('due_at', { ascending: true, nullsFirst: false })
          .limit(12),
      ]);

      if (accountsRes.error || assignmentsRes.error) {
        setErrorMessage(
          accountsRes.error?.message ||
            assignmentsRes.error?.message ||
            'Unable to reach Academic Rescue.',
        );
        return;
      }

      setAccounts(accountsRes.data ?? []);
      const nextCourseMap = new Map<string, CourseRow>();
      for (const c of coursesRes.data ?? []) {
        nextCourseMap.set(c.id, c);
      }
      setCourseMap(nextCourseMap);
      setAssignments(assignmentsRes.data ?? []);
    } catch {
      setIsOffline(true);
      setErrorMessage('Network error while connecting to Academic Rescue.');
    }
  }, []);

  useEffect(() => {
    void loadPopupData();
  }, [loadPopupData]);

  async function handleSyncNow() {
    if (syncing) return;
    setSyncing(true);
    setErrorMessage(null);
    try {
      const { data, error } = await supabase.functions.invoke<
        { success?: boolean } & FunctionErrorPayload
      >('sync-classroom', { body: {} });
      if (error || data?.error) {
        setErrorMessage(
          await extractEdgeFunctionError(error, data, 'Classroom sync failed.'),
        );
      } else {
        await loadPopupData();
      }
    } catch {
      setErrorMessage('Network error while syncing Classroom.');
    } finally {
      setSyncing(false);
    }
  }

  async function handleRescueNow(assignmentId: string) {
    setRescuingId(assignmentId);
    setErrorMessage(null);

    const { data, error } = await supabase.functions.invoke<
      { success?: boolean } & FunctionErrorPayload
    >('generate-rescue', {
      body: { assignment_id: assignmentId },
    });

    if (error || data?.error) {
      setErrorMessage(
        await extractEdgeFunctionError(error, data, 'Failed to generate rescue draft.'),
      );
      setRescuingId(null);
      return;
    }

    setRescuingId(null);
    openUrlInTab(`${WEB_APP_ORIGIN}/workspace/${assignmentId}`);
  }

  const activeAccount = useMemo(
    () => accounts.find((a) => a.status === 'active') ?? null,
    [accounts],
  );
  const revokedAccount = useMemo(
    () =>
      !activeAccount
        ? accounts.find((a) => a.status === 'revoked' || a.status === 'error' || a.status === 'expired') ??
          null
        : null,
    [accounts, activeAccount],
  );

  const summary = useMemo(() => {
    let needsAttention = 0;
    for (const item of assignments) {
      if (
        item.system_state === 'AT_RISK' ||
        item.system_state === 'PENDING' ||
        item.system_state === 'OVERDUE'
      ) {
        needsAttention += 1;
      }
    }
    const priority =
      assignments.find((a) => a.system_state === 'AT_RISK') ??
      assignments.find((a) => a.system_state === 'DRAFT_READY') ??
      assignments[0] ??
      null;

    return {
      upcomingCount: assignments.length,
      needsAttention,
      priority,
      rest: assignments.filter((a) => a.id !== priority?.id).slice(0, 3),
    };
  }, [assignments]);

  const lastSyncedLabel = useMemo(() => {
    if (!activeAccount?.last_synced_at) return 'Not synced yet';
    return `Synced ${new Date(activeAccount.last_synced_at).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    })}`;
  }, [activeAccount]);

  return (
    <div className="flex min-h-[460px] w-[380px] flex-col bg-[#FAF8F5] text-[#16161A]">
      {/* Header */}
      <header className="flex items-center justify-between border-b border-[#E4E0D8] bg-white px-4 py-3">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#1D4ED8] text-white">
            <ShieldCheck className="h-4 w-4" strokeWidth={1.75} />
          </div>
          <div>
            <span className="block text-xs font-semibold tracking-tight text-[#16161A]">
              Academic Rescue
            </span>
            <span className="block text-[10px] text-[#71717A]">
              {activeAccount
                ? activeAccount.provider_email || 'Classroom connected'
                : revokedAccount
                  ? 'Access revoked'
                  : authStatus === 'authenticated'
                    ? 'Classroom not linked'
                    : 'Signed out'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1">
          {authStatus === 'authenticated' && activeAccount && (
            <button
              type="button"
              onClick={() => void handleSyncNow()}
              disabled={syncing}
              title="Sync Classroom"
              aria-label="Sync Classroom"
              className="rounded-lg p-1.5 text-[#52525B] transition hover:bg-[#F3F0EA] hover:text-[#16161A] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${syncing ? 'animate-spin text-[#1D4ED8]' : ''}`}
                strokeWidth={1.75}
              />
            </button>
          )}
          <button
            type="button"
            onClick={() => openUrlInTab(`${WEB_APP_ORIGIN}/settings`)}
            title="Settings"
            aria-label="Open Settings"
            className="rounded-lg p-1.5 text-[#52525B] transition hover:bg-[#F3F0EA] hover:text-[#16161A]"
          >
            <Settings className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>
      </header>

      <main className="flex-1 space-y-3 p-4">
        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
          >
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* State 7: Loading */}
        {authStatus === 'loading' && (
          <div className="flex h-64 flex-col items-center justify-center gap-2 text-xs text-[#71717A]">
            <Loader2 className="h-5 w-5 animate-spin text-[#1D4ED8]" strokeWidth={1.75} />
            Checking Academic Rescue session...
          </div>
        )}

        {/* State 8: Offline / Network Failure */}
        {authStatus !== 'loading' && isOffline && (
          <div className="flex h-64 flex-col items-center justify-center rounded-xl border border-[#E4E0D8] bg-white p-6 text-center">
            <WifiOff className="mb-2 h-6 w-6 text-[#71717A]" strokeWidth={1.75} />
            <p className="text-sm font-semibold text-[#16161A]">You&apos;re offline</p>
            <p className="mt-1 text-xs text-[#52525B]">
              Reconnect to the internet to sync Google Classroom and view drafts.
            </p>
            <button
              type="button"
              onClick={() => void loadPopupData()}
              className="mt-4 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-medium text-white hover:bg-[#1E40AF]"
            >
              Retry
            </button>
          </div>
        )}

        {/* State 1 & 9: Not Signed In or Session Expired */}
        {!isOffline && (authStatus === 'unauthenticated' || authStatus === 'expired') && (
          <div className="flex h-64 flex-col items-center justify-center rounded-xl border border-[#E4E0D8] bg-white p-6 text-center">
            <h2 className="font-serif-display text-2xl text-[#16161A]">
              {authStatus === 'expired' ? 'Session expired' : 'Stay ahead of deadlines'}
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-[#52525B]">
              {authStatus === 'expired'
                ? 'Sign in again on the web app to refresh your Academic Rescue session.'
                : 'Sign in with Google on Academic Rescue to sync your courses and drafts.'}
            </p>
            <button
              type="button"
              onClick={() => openUrlInTab(`${WEB_APP_ORIGIN}/login`)}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-medium text-white hover:bg-[#1E40AF]"
            >
              Continue with Google
              <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          </div>
        )}

        {/* State 10: Classroom Access Revoked / Error */}
        {!isOffline && authStatus === 'authenticated' && revokedAccount && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
            <p className="text-xs font-semibold text-amber-900">
              Google Classroom access needs reconnection
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-amber-800">
              Permissions for {revokedAccount.provider_email || 'your account'} expired or
              were revoked.
            </p>
            <button
              type="button"
              onClick={() => openUrlInTab(`${WEB_APP_ORIGIN}/settings`)}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-amber-900 px-3 py-1.5 text-xs font-medium text-white"
            >
              Reconnect Classroom
              <ExternalLink className="h-3 w-3" strokeWidth={1.75} />
            </button>
          </div>
        )}

        {/* State 2: Signed In, Classroom Not Connected */}
        {!isOffline &&
          authStatus === 'authenticated' &&
          !activeAccount &&
          !revokedAccount && (
            <div className="flex h-60 flex-col items-center justify-center rounded-xl border border-[#E4E0D8] bg-white p-6 text-center">
              <h2 className="font-serif-display text-2xl text-[#16161A]">
                Connect Google Classroom
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-[#52525B]">
                You&apos;re signed in. Authorize read-only Classroom access on the
                dashboard to import your assignments.
              </p>
              <button
                type="button"
                onClick={() => openUrlInTab(`${WEB_APP_ORIGIN}/dashboard`)}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-medium text-white hover:bg-[#1E40AF]"
              >
                Connect Classroom
                <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </div>
          )}

        {/* States 3, 4, 5, 6: Classroom Connected */}
        {!isOffline && authStatus === 'authenticated' && activeAccount && (
          <>
            {/* Status Strip */}
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl border border-[#E4E0D8] bg-white px-3 py-2.5">
                <span className="block text-[10px] text-[#71717A]">Upcoming</span>
                <span className="font-mono-num text-base font-semibold text-[#16161A]">
                  {summary.upcomingCount}
                </span>
              </div>
              <div className="rounded-xl border border-[#E4E0D8] bg-white px-3 py-2.5">
                <span className="block text-[10px] text-[#71717A]">Attention</span>
                <span className="font-mono-num text-base font-semibold text-rose-700">
                  {summary.needsAttention}
                </span>
              </div>
              <div className="rounded-xl border border-[#E4E0D8] bg-white px-3 py-2.5">
                <span className="block text-[10px] text-[#71717A]">Next Due</span>
                <span className="font-mono-num block truncate text-xs font-semibold text-[#1D4ED8]">
                  {summary.priority
                    ? formatCompactCountdown(summary.priority.due_at)
                    : 'None'}
                </span>
              </div>
            </div>

            {!summary.priority ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-[#E4E0D8] bg-white p-6 text-center">
                <CheckCircle2 className="mb-2 h-6 w-6 text-emerald-700" strokeWidth={1.75} />
                <p className="text-xs font-semibold text-[#16161A]">All caught up</p>
                <p className="mt-1 text-[11px] text-[#52525B]">
                  No pending or at-risk assignments right now.
                </p>
              </div>
            ) : (
              <>
                {/* Priority Assignment Spotlight */}
                {(() => {
                  const p = summary.priority;
                  const pill = STATE_PILLS[p.system_state];
                  const course = courseMap.get(p.course_id);
                  const isDraftReady =
                    p.system_state === 'DRAFT_READY' || p.system_state === 'UNDER_REVIEW';
                  const canRescue =
                    p.system_state === 'PENDING' ||
                    p.system_state === 'AT_RISK' ||
                    p.system_state === 'FAILED';

                  return (
                    <div className="rounded-xl border border-[#E4E0D8] bg-white p-3.5">
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <span className="truncate text-[10px] font-medium uppercase tracking-wide text-[#71717A]">
                          Priority · {course?.name ?? 'Course'}
                        </span>
                        <span
                          className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${pill.className}`}
                        >
                          {pill.label}
                        </span>
                      </div>

                      <p className="line-clamp-2 text-xs font-semibold text-[#16161A]">
                        {p.title}
                      </p>

                      <div className="mt-2.5 flex items-center justify-between gap-2">
                        <span className="font-mono-num inline-flex items-center gap-1 text-[11px] text-[#52525B]">
                          <Clock className="h-3 w-3 text-[#71717A]" strokeWidth={1.75} />
                          {formatCompactCountdown(p.due_at)}
                        </span>

                        <div className="flex items-center gap-1.5">
                          {canRescue && (
                            <button
                              type="button"
                              onClick={() => void handleRescueNow(p.id)}
                              disabled={rescuingId === p.id}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#1D4ED8] px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-[#1E40AF] disabled:opacity-60"
                            >
                              {rescuingId === p.id ? (
                                <Loader2 className="h-3 w-3 animate-spin" strokeWidth={1.75} />
                              ) : (
                                <Sparkles className="h-3 w-3" strokeWidth={1.75} />
                              )}
                              Rescue
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openUrlInTab(`${WEB_APP_ORIGIN}/workspace/${p.id}`)}
                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-medium ${
                              isDraftReady
                                ? 'bg-[#6D28D9] text-white hover:bg-[#5B21B6]'
                                : 'border border-[#E4E0D8] bg-[#FAF8F5] text-[#16161A] hover:bg-[#F3F0EA]'
                            }`}
                          >
                            <FileText className="h-3 w-3" strokeWidth={1.75} />
                            {isDraftReady ? 'Open Draft' : 'Workspace'}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Compact Remaining List */}
                {summary.rest.length > 0 && (
                  <div className="divide-y divide-[#E4E0D8] overflow-hidden rounded-xl border border-[#E4E0D8] bg-white">
                    {summary.rest.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => openUrlInTab(`${WEB_APP_ORIGIN}/workspace/${item.id}`)}
                        className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left transition hover:bg-[#FAF8F5]"
                      >
                        <span className="truncate text-xs font-medium text-[#16161A]">
                          {item.title}
                        </span>
                        <span className="font-mono-num shrink-0 text-[10px] text-[#71717A]">
                          {formatCompactCountdown(item.due_at)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}

            {/* Quick Actions */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => openUrlInTab(`${WEB_APP_ORIGIN}/dashboard`)}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E4E0D8] bg-white px-3 py-2 text-[11px] font-medium text-[#16161A] transition hover:bg-[#F3F0EA]"
              >
                <LayoutDashboard className="h-3.5 w-3.5 text-[#1D4ED8]" strokeWidth={1.75} />
                Open Dashboard
              </button>
              <button
                type="button"
                onClick={() => openUrlInTab(`${WEB_APP_ORIGIN}/dashboard?view=assignments`)}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E4E0D8] bg-white px-3 py-2 text-[11px] font-medium text-[#16161A] transition hover:bg-[#F3F0EA]"
              >
                <FileText className="h-3.5 w-3.5 text-[#52525B]" strokeWidth={1.75} />
                View Assignments
              </button>
            </div>
          </>
        )}
      </main>

      {/* Footer */}
      <footer className="flex items-center justify-between border-t border-[#E4E0D8] bg-white px-4 py-2.5 text-[10px] text-[#71717A]">
        <span className="font-mono-num">{lastSyncedLabel}</span>
        <button
          type="button"
          onClick={() => openUrlInTab(`${WEB_APP_ORIGIN}/settings`)}
          className="font-medium text-[#1D4ED8] hover:underline"
        >
          Manage accounts
        </button>
      </footer>
    </div>
  );
}
