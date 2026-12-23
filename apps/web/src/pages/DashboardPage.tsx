import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  BookOpen,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
} from 'lucide-react';
import type { SystemState } from '@academic-rescue/shared';
import {
  backend,
  extractEdgeFunctionError,
  getActiveSession,
  invokeLambda,
  isValidGoogleClassroomUrl,
  type AssignmentRow,
  type ConnectedAccountRow,
  type CourseRow,
} from '../lib/backend';
import { buildGoogleClassroomAuthUrl } from '../lib/googleOAuth';
import {
  isAssignmentSubmitted,
  sortAssignmentsByUrgency,
} from '../lib/assignmentUtils';
import { LiveCountdown } from '../components/LiveCountdown';
import { AppShell, type NavSectionKey } from '../components/AppShell';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';

type FilterTab = 'all' | 'needs_rescue' | 'drafts_ready' | 'submitted';
type BadgeTone = 'neutral' | 'lime' | 'violet' | 'blue' | 'success' | 'warning' | 'danger';

const UNSUBMITTED_LMS_STATES: ReadonlySet<string> = new Set([
  'NEW',
  'CREATED',
  'RECLAIMED_BY_STUDENT',
]);

const STATE_PILLS: Record<SystemState, { label: string; tone: BadgeTone }> = {
  NO_DUE_DATE: { label: 'No Due Date', tone: 'neutral' },
  UPCOMING: { label: 'Upcoming', tone: 'neutral' },
  PENDING: { label: 'Pending', tone: 'warning' },
  AT_RISK: { label: 'At Risk', tone: 'danger' },
  RESCUE_PROCESSING: { label: 'Drafting', tone: 'violet' },
  DRAFT_READY: { label: 'Draft Ready', tone: 'violet' },
  UNDER_REVIEW: { label: 'In Review', tone: 'violet' },
  SUBMITTED: { label: 'Submitted', tone: 'success' },
  OVERDUE: { label: 'Overdue', tone: 'danger' },
  FAILED: { label: 'Retry Needed', tone: 'danger' },
};

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

export function DashboardPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [userEmail, setUserEmail] = useState<string>('');
  const [userName, setUserName] = useState<string>('');
  const [accounts, setAccounts] = useState<ConnectedAccountRow[]>([]);
  const [courses, setCourses] = useState<CourseRow[]>([]);
  const [assignments, setAssignments] = useState<AssignmentRow[]>([]);
  const [draftReadyIds, setDraftReadyIds] = useState<Set<string>>(new Set());

  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [rescuingId, setRescuingId] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [navSection, setNavSection] = useState<NavSectionKey>('overview');
  const [activeTab, setActiveTab] = useState<FilterTab>('all');
  const [selectedCourseId, setSelectedCourseId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const loadDashboardData = useCallback(async () => {
    setErrorMessage(null);
    const session = await getActiveSession();

    if (!session) {
      setLoading(false);
      return;
    }

    const userId = session.user.id;
    setUserEmail(session.user.email ?? '');
    if (session.user.name) {
      setUserName(session.user.name.split(' ')[0] ?? '');
    }

    const [profileRes, accountsRes, coursesRes, assignmentsRes, generationsRes] =
      await Promise.all([
        backend.from('profiles').select('full_name').eq('id', userId).maybeSingle(),
        backend
          .from('connected_accounts')
          .select('*')
          .eq('user_id', userId)
          .eq('status', 'active')
          .order('created_at', { ascending: true }),
        backend
          .from('courses')
          .select('*')
          .eq('user_id', userId)
          .order('name', { ascending: true }),
        backend.from('assignments').select('*').eq('user_id', userId),
        backend.from('ai_generations').select('assignment_id, status').eq('user_id', userId),
      ]);

    const profileData = profileRes.data as { full_name?: string | null } | null;
    if (profileData?.full_name) {
      setUserName(profileData.full_name.split(' ')[0] ?? '');
    }
    if (accountsRes.error) setErrorMessage(accountsRes.error.message);
    if (assignmentsRes.error) setErrorMessage(assignmentsRes.error.message);

    setAccounts((accountsRes.data as ConnectedAccountRow[] | null) ?? []);
    setCourses((coursesRes.data as CourseRow[] | null) ?? []);
    setAssignments((assignmentsRes.data as AssignmentRow[] | null) ?? []);

    const readySet = new Set<string>();
    const genRows = (generationsRes.data as Array<{ assignment_id: string; status: string }> | null) ?? [];
    for (const row of genRows) {
      if (row.status === 'DRAFT_READY') {
        readySet.add(row.assignment_id);
      }
    }
    setDraftReadyIds(readySet);
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadDashboardData();
  }, [loadDashboardData]);

  useEffect(() => {
    const viewParam = searchParams.get('view') as NavSectionKey | null;
    if (viewParam) {
      setNavSection(viewParam);
      if (viewParam === 'rescue_queue') setActiveTab('needs_rescue');
      else if (viewParam === 'drafts') setActiveTab('drafts_ready');
      else if (viewParam === 'assignments' || viewParam === 'overview') setActiveTab('all');
    }

    const syncParam = searchParams.get('sync');
    if (syncParam === 'pending') {
      setSyncNotice(
        'Classroom connected. Initial synchronization is still finishing — click Sync Now in a moment.',
      );
      searchParams.delete('sync');
      setSearchParams(searchParams, { replace: true });
    } else if (syncParam === 'partial') {
      setErrorMessage(
        'Classroom connected, but initial sync hit a partial error. Click Sync Now to retry.',
      );
      searchParams.delete('sync');
      setSearchParams(searchParams, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  function handleSelectNavSection(section: NavSectionKey) {
    setNavSection(section);
    if (section === 'rescue_queue') setActiveTab('needs_rescue');
    else if (section === 'drafts' || section === 'research') setActiveTab('drafts_ready');
    else setActiveTab('all');
  }

  function handleConnectClassroom() {
    try {
      const authUrl = buildGoogleClassroomAuthUrl({ returnTo: '/dashboard' });
      window.location.assign(authUrl);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to start OAuth flow.');
    }
  }

  async function handleSyncNow() {
    if (syncing) return;
    setSyncing(true);
    setErrorMessage(null);
    setSyncNotice(null);

    try {
      const { data, error } = await invokeLambda<{
        success?: boolean;
        syncedCourses?: number;
        syncedAssignments?: number;
      }>('sync-classroom', {});

      if (error || data?.error) {
        setErrorMessage(
          await extractEdgeFunctionError(error, data, 'Classroom synchronization failed.'),
        );
        return;
      }

      await loadDashboardData();
      setSyncNotice(
        `Synced ${data?.syncedCourses ?? 0} courses and ${data?.syncedAssignments ?? 0} assignments.`,
      );
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Sync failed.');
    } finally {
      setSyncing(false);
    }
  }

  async function handleRescueNow(assignmentId: string, practiceMode = false) {
    if (rescuingId) return;
    setRescuingId(assignmentId);
    setErrorMessage(null);

    try {
      const { data, error } = await invokeLambda<{ success?: boolean }>(
        'generate-rescue',
        { assignment_id: assignmentId, practice_mode: practiceMode },
      );

      if (error || data?.error) {
        setErrorMessage(
          await extractEdgeFunctionError(error, data, 'Failed to generate rescue draft.'),
        );
        return;
      }

      navigate(`/workspace/${assignmentId}${practiceMode ? '?practice=1' : ''}`);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Rescue generation failed.');
    } finally {
      setRescuingId(null);
    }
  }

  async function handleToggleRescue(assignment: AssignmentRow) {
    const nextValue = !assignment.rescue_enabled;
    setAssignments((prev) =>
      prev.map((item) =>
        item.id === assignment.id ? { ...item, rescue_enabled: nextValue } : item,
      ),
    );

    const { error } = await backend
      .from('assignments')
      .update({ rescue_enabled: nextValue })
      .eq('id', assignment.id);

    if (error) {
      setAssignments((prev) =>
        prev.map((item) =>
          item.id === assignment.id ? { ...item, rescue_enabled: !nextValue } : item,
        ),
      );
      setErrorMessage(`Failed to update rescue toggle: ${error.message}`);
    }
  }

  const courseById = useMemo(() => {
    const map = new Map<string, CourseRow>();
    for (const course of courses) {
      map.set(course.id, course);
    }
    return map;
  }, [courses]);

  const sortedAssignments = useMemo(
    () => sortAssignmentsByUrgency(assignments, draftReadyIds),
    [assignments, draftReadyIds],
  );

  const metrics = useMemo(() => {
    let pending = 0;
    let draftsReady = 0;
    let submitted = 0;
    let nextDueAssignment: AssignmentRow | null = null;
    const nowMs = Date.now();

    for (const item of sortedAssignments) {
      const isSub = isAssignmentSubmitted(item);
      const isDraft =
        draftReadyIds.has(item.id) ||
        item.system_state === 'DRAFT_READY' ||
        item.system_state === 'UNDER_REVIEW';

      if (isSub) {
        submitted += 1;
        continue;
      }
      if (isDraft) {
        draftsReady += 1;
      } else {
        pending += 1;
      }

      if (item.due_at && new Date(item.due_at).getTime() > nowMs) {
        if (
          !nextDueAssignment ||
          new Date(item.due_at).getTime() <
            new Date(nextDueAssignment.due_at ?? 0).getTime()
        ) {
          nextDueAssignment = item;
        }
      }
    }

    return {
      total: sortedAssignments.length,
      pending,
      draftsReady,
      submitted,
      nextDueAssignment,
    };
  }, [draftReadyIds, sortedAssignments]);

  const lastSyncedLabel = useMemo(() => {
    const timestamps = accounts
      .map((a) => a.last_synced_at)
      .filter((t): t is string => Boolean(t))
      .sort()
      .reverse();
    if (timestamps.length === 0) return 'NEVER SYNCED';
    return `SYNCED ${new Date(timestamps[0]!).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    })}`;
  }, [accounts]);

  const filteredAssignments = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return sortedAssignments.filter((item) => {
      if (selectedCourseId !== 'all' && item.course_id !== selectedCourseId) {
        return false;
      }

      const isSub = isAssignmentSubmitted(item);
      const isDraft =
        draftReadyIds.has(item.id) ||
        item.system_state === 'DRAFT_READY' ||
        item.system_state === 'UNDER_REVIEW';

      if (activeTab === 'needs_rescue') {
        if (isSub || isDraft) return false;
      } else if (activeTab === 'drafts_ready') {
        if (!isDraft || isSub) return false;
      } else if (activeTab === 'submitted') {
        if (!isSub) return false;
      }

      if (query) {
        const courseName = courseById.get(item.course_id)?.name.toLowerCase() ?? '';
        if (!item.title.toLowerCase().includes(query) && !courseName.includes(query)) {
          return false;
        }
      }

      return true;
    });
  }, [activeTab, courseById, draftReadyIds, searchQuery, selectedCourseId, sortedAssignments]);

  const emptyStateMessage = useMemo(() => {
    if (accounts.length === 0) {
      return 'No Google Classroom account connected yet. Connect your account to import coursework.';
    }
    switch (activeTab) {
      case 'needs_rescue':
        return 'All clear. No unsubmitted assignments need rescue right now.';
      case 'drafts_ready':
        return 'No drafts ready yet. Trigger Rescue Now on any pending assignment.';
      case 'submitted':
        return 'No submitted assignments recorded yet.';
      default:
        return 'No assignments match the current course or search filter.';
    }
  }, [accounts.length, activeTab]);

  const headerActions = (
    <>
      <span className="font-mono-num hidden text-[11px] text-zinc-500 sm:inline">
        {lastSyncedLabel}
      </span>
      {accounts.length > 0 ? (
        <Button
          variant="secondary"
          size="sm"
          disabled={syncing}
          onClick={() => void handleSyncNow()}
        >
          {syncing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
          )}
          {syncing ? 'Syncing...' : 'Sync Now'}
        </Button>
      ) : (
        <Button size="sm" onClick={handleConnectClassroom}>
          Connect Classroom
        </Button>
      )}
    </>
  );

  return (
    <AppShell
      activeSection={navSection}
      onSelectSection={handleSelectNavSection}
      userEmail={userEmail}
      headerActions={headerActions}
    >
      <div className="mx-auto max-w-5xl space-y-6">
        {/* Welcome & Next Deadline */}
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-[#FAFAFA] sm:text-3xl">
              {getTimeGreeting()}
              {userName ? `, ${userName}` : ''}.
            </h1>
            <p className="mt-1 text-xs text-zinc-400">
              {accounts.length > 0
                ? `Connected to ${accounts.map((a) => a.provider_email || 'Google Classroom').join(', ')}`
                : 'Connect Google Classroom to monitor upcoming deadlines.'}
            </p>
          </div>

          {metrics.nextDueAssignment && (
            <div className="rounded-xl border border-white/[0.08] bg-[#111114] px-4 py-2.5">
              <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                NEXT DEADLINE
              </span>
              <div className="mt-0.5 flex items-center gap-2">
                <LiveCountdown dueAt={metrics.nextDueAssignment.due_at} isSubmitted={false} />
                <span className="max-w-[200px] truncate text-xs font-medium text-[#FAFAFA]">
                  {metrics.nextDueAssignment.title}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Alerts */}
        {errorMessage && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-300"
          >
            <span>{errorMessage}</span>
            {(errorMessage.toLowerCase().includes('oauth') ||
              errorMessage.toLowerCase().includes('token') ||
              errorMessage.toLowerCase().includes('permission')) && (
              <Button variant="danger" size="sm" onClick={handleConnectClassroom}>
                Reconnect Classroom
              </Button>
            )}
          </div>
        )}

        {syncNotice && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
            <span>{syncNotice}</span>
            <button
              type="button"
              onClick={() => setSyncNotice(null)}
              className="text-[11px] font-medium underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Metrics Strip */}
        <section aria-label="Assignment summary" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <MetricCard label="Total Assignments" value={metrics.total} />
          <MetricCard label="Pending" value={metrics.pending} valueClass="text-[#D4FF33]" />
          <MetricCard label="Drafts Ready" value={metrics.draftsReady} valueClass="text-violet-400" />
          <MetricCard label="Submitted" value={metrics.submitted} valueClass="text-emerald-400" />
        </section>

        {/* Filter Bar */}
        <section className="space-y-3 rounded-xl border border-white/[0.08] bg-[#111114] p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Filter assignments">
              {(
                [
                  ['all', 'All'],
                  ['needs_rescue', 'Needs Rescue'],
                  ['drafts_ready', 'Drafts Ready'],
                  ['submitted', 'Submitted'],
                ] as const
              ).map(([tabKey, label]) => (
                <button
                  key={tabKey}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tabKey}
                  onClick={() => setActiveTab(tabKey)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    activeTab === tabKey
                      ? 'bg-[#D4FF33] text-[#09090B] font-semibold'
                      : 'bg-[#18181B] text-zinc-400 hover:bg-[#222226] hover:text-[#FAFAFA]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-2 h-3.5 w-3.5 text-zinc-500"
                strokeWidth={1.75}
              />
              <input
                type="search"
                aria-label="Search assignments"
                placeholder="Search title or course..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full rounded-lg border border-white/[0.08] bg-[#09090B] py-1.5 pl-8 pr-3 text-xs text-[#FAFAFA] placeholder:text-zinc-500 focus:border-[#D4FF33]/50 focus:outline-none sm:w-60"
              />
            </div>
          </div>

          {courses.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 border-t border-white/[0.08] pt-3">
              <button
                type="button"
                onClick={() => setSelectedCourseId('all')}
                className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                  selectedCourseId === 'all'
                    ? 'border-[#D4FF33]/40 bg-[#D4FF33]/10 text-[#D4FF33]'
                    : 'border-white/[0.08] bg-[#18181B] text-zinc-400 hover:text-[#FAFAFA]'
                }`}
              >
                All Courses
              </button>
              {courses.map((course) => (
                <button
                  key={course.id}
                  type="button"
                  onClick={() => setSelectedCourseId(course.id)}
                  className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                    selectedCourseId === course.id
                      ? 'border-[#D4FF33]/40 bg-[#D4FF33]/10 text-[#D4FF33]'
                      : 'border-white/[0.08] bg-[#18181B] text-zinc-400 hover:text-[#FAFAFA]'
                  }`}
                >
                  {course.name}
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Assignment List */}
        <section className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#111114]">
          {loading ? (
            <div className="flex items-center justify-center gap-2 p-12 font-mono text-xs text-zinc-500">
              <Loader2 className="h-4 w-4 animate-spin" strokeWidth={1.75} />
              LOADING_ASSIGNMENTS...
            </div>
          ) : filteredAssignments.length === 0 ? (
            <div className="p-12 text-center">
              <BookOpen className="mx-auto mb-2 h-6 w-6 text-zinc-500" strokeWidth={1.75} />
              <p className="text-sm font-medium text-[#FAFAFA]">{emptyStateMessage}</p>
            </div>
          ) : (
            <div className="divide-y divide-white/[0.08]">
              {filteredAssignments.map((assignment) => {
                const course = courseById.get(assignment.course_id);
                const isSub = isAssignmentSubmitted(assignment);
                const hasDraftReady =
                  draftReadyIds.has(assignment.id) ||
                  assignment.system_state === 'DRAFT_READY' ||
                  assignment.system_state === 'UNDER_REVIEW';

                const effectiveState: SystemState = isSub ? 'SUBMITTED' : assignment.system_state;
                const pill = STATE_PILLS[effectiveState];

                const canRescueNow =
                  !isSub &&
                  !hasDraftReady &&
                  (UNSUBMITTED_LMS_STATES.has(assignment.lms_submission_state) ||
                    assignment.system_state === 'PENDING' ||
                    assignment.system_state === 'AT_RISK' ||
                    assignment.system_state === 'FAILED');

                return (
                  <div
                    key={assignment.id}
                    className={`flex flex-col justify-between gap-4 px-5 py-4 transition hover:bg-white/[0.02] sm:flex-row sm:items-center ${
                      effectiveState === 'AT_RISK' ? 'border-l-2 border-l-rose-500' : ''
                    }`}
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11px] uppercase tracking-wide text-zinc-500">
                          {course?.name ?? 'Course'}
                        </span>
                        <Badge tone={pill.tone}>{pill.label}</Badge>
                      </div>

                      <div className="truncate text-sm font-semibold text-[#FAFAFA]">
                        {assignment.title}
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3 text-zinc-500" strokeWidth={1.75} />
                          <LiveCountdown dueAt={assignment.due_at} isSubmitted={isSub} />
                        </span>

                        {!isSub && (
                          <button
                            type="button"
                            role="switch"
                            aria-checked={assignment.rescue_enabled}
                            aria-label={`Auto-rescue ${assignment.title}`}
                            onClick={() => void handleToggleRescue(assignment)}
                            className="inline-flex items-center gap-1.5 text-[11px] text-zinc-500 hover:text-zinc-200"
                          >
                            <span
                              className={`inline-block h-2 w-2 rounded-full ${
                                assignment.rescue_enabled ? 'bg-[#D4FF33]' : 'bg-zinc-700'
                              }`}
                            />
                            Auto-rescue {assignment.rescue_enabled ? 'on' : 'off'}
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                      {hasDraftReady && !isSub && (
                        <Link to={`/workspace/${assignment.id}`}>
                          <Button variant="secondary" size="sm" className="border-[#8B5CF6]/40 text-violet-300 hover:bg-[#8B5CF6]/15">
                            <FileText className="h-3.5 w-3.5" strokeWidth={1.75} />
                            Open Rescue Draft
                          </Button>
                        </Link>
                      )}

                      {canRescueNow && (
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={rescuingId === assignment.id}
                          onClick={() => void handleRescueNow(assignment.id, false)}
                        >
                          {rescuingId === assignment.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
                          ) : (
                            <Sparkles className="h-3.5 w-3.5" strokeWidth={1.75} />
                          )}
                          {rescuingId === assignment.id ? 'Drafting...' : 'Rescue Now'}
                        </Button>
                      )}

                      {isSub && (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={rescuingId === assignment.id}
                          onClick={() => void handleRescueNow(assignment.id, true)}
                        >
                          <CheckCircle2
                            className="h-3.5 w-3.5 text-emerald-400"
                            strokeWidth={1.75}
                          />
                          Practice Draft
                        </Button>
                      )}

                      {isValidGoogleClassroomUrl(assignment.alternate_link) && (
                        <a
                          href={assignment.alternate_link!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-[#18181B] px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:bg-[#222226] hover:text-[#FAFAFA]"
                        >
                          Classroom
                          <ExternalLink className="h-3 w-3" strokeWidth={1.75} />
                        </a>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}

function MetricCard({
  label,
  value,
  valueClass = 'text-[#FAFAFA]',
}: {
  label: string;
  value: number;
  valueClass?: string;
}) {
  return (
    <div className="rounded-xl border border-white/[0.08] bg-[#111114] p-4">
      <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
        {label}
      </span>
      <p className={`font-mono-num mt-1.5 text-2xl font-semibold ${valueClass}`}>{value}</p>
    </div>
  );
}
