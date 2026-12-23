/**
 * Supabase Edge Function: sync-classroom
 *
 * Synchronizes active Google Classroom courses, published coursework, and
 * student submission states into `public.courses` and `public.assignments`.
 * Supports both authenticated user JWT calls and internal `service_role`
 * calls for background cron workers.
 */

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const FIVE_MINUTES_MS = 5 * 60 * 1000;
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

type LmsSubmissionState =
  | 'NEW'
  | 'CREATED'
  | 'TURNED_IN'
  | 'RETURNED'
  | 'RECLAIMED_BY_STUDENT';

type SystemState =
  | 'NO_DUE_DATE'
  | 'UPCOMING'
  | 'PENDING'
  | 'AT_RISK'
  | 'RESCUE_PROCESSING'
  | 'DRAFT_READY'
  | 'UNDER_REVIEW'
  | 'SUBMITTED'
  | 'OVERDUE'
  | 'FAILED';

const PRESERVED_ACTIVE_SYSTEM_STATES: ReadonlySet<SystemState> = new Set<SystemState>([
  'RESCUE_PROCESSING',
  'DRAFT_READY',
  'UNDER_REVIEW',
]);

export interface AssignmentMaterial {
  type: 'drive_file' | 'youtube_video' | 'link' | 'form';
  title: string | null;
  url: string | null;
  externalId: string | null;
}

interface ConnectedAccountRow {
  id: string;
  user_id: string;
  status: string;
}

interface OAuthTokenRow {
  refresh_token: string;
  access_token: string | null;
  expires_at: string | null;
}

interface GoogleTokenRefreshResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface GoogleCourse {
  id: string;
  name: string;
  section?: string;
  courseState?: 'ACTIVE' | 'ARCHIVED' | 'PROVISIONED' | 'DECLINED' | 'SUSPENDED';
  alternateLink?: string;
}

interface GoogleCoursesListResponse {
  courses?: GoogleCourse[];
  nextPageToken?: string;
}

interface GoogleDate {
  year: number;
  month: number;
  day: number;
}

interface GoogleTimeOfDay {
  hours?: number;
  minutes?: number;
  seconds?: number;
}

interface GoogleMaterial {
  driveFile?: {
    driveFile?: {
      id?: string;
      title?: string;
      alternateLink?: string;
    };
  };
  youtubeVideo?: {
    id?: string;
    title?: string;
    alternateLink?: string;
  };
  link?: {
    url?: string;
    title?: string;
  };
  form?: {
    formUrl?: string;
    title?: string;
  };
}

interface GoogleCourseWork {
  id: string;
  courseId: string;
  title: string;
  description?: string;
  alternateLink?: string;
  dueDate?: GoogleDate;
  dueTime?: GoogleTimeOfDay;
  maxPoints?: number;
  materials?: GoogleMaterial[];
}

interface GoogleCourseWorkListResponse {
  courseWork?: GoogleCourseWork[];
  nextPageToken?: string;
}

interface GoogleStudentSubmission {
  id: string;
  courseWorkId: string;
  state?: LmsSubmissionState;
}

interface GoogleStudentSubmissionsListResponse {
  studentSubmissions?: GoogleStudentSubmission[];
  nextPageToken?: string;
}

interface ExistingAssignmentRow {
  google_coursework_id: string;
  system_state: SystemState;
}

interface ServiceRoleSyncRequest {
  accountId?: unknown;
  account_id?: unknown;
}

function jsonResponse(body: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json',
    },
  });
}

/**
 * Retrieves a valid Google OAuth access_token for a connected account,
 * refreshing it via Google's token endpoint if it expires within 5 minutes.
 */
async function getValidAccessToken(
  supabaseAdmin: SupabaseClient,
  accountId: string,
  googleClientId: string,
  googleClientSecret: string,
): Promise<string> {
  const { data: tokenRows, error: tokenError } = await supabaseAdmin.rpc('get_oauth_tokens', {
    p_account_id: accountId,
  });

  const tokenRow = (tokenRows as OAuthTokenRow[] | null)?.[0];

  if (tokenError) {
    throw new Error(`Failed to fetch OAuth token record for account ${accountId}: ${tokenError.message}`);
  }

  if (!tokenRow) {
    await supabaseAdmin
      .from('connected_accounts')
      .update({ status: 'error' })
      .eq('id', accountId);

    throw new Error(
      `OAuth token record not found for account ${accountId}. Please reconnect Google Classroom.`,
    );
  }

  const nowMs = Date.now();
  if (tokenRow.access_token && tokenRow.expires_at) {
    const expiresAtMs = new Date(tokenRow.expires_at).getTime();
    if (!Number.isNaN(expiresAtMs) && expiresAtMs - nowMs > FIVE_MINUTES_MS) {
      return tokenRow.access_token;
    }
  }

  const refreshParams = new URLSearchParams({
    client_id: googleClientId,
    client_secret: googleClientSecret,
    refresh_token: tokenRow.refresh_token,
    grant_type: 'refresh_token',
  });

  const refreshRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: refreshParams.toString(),
  });

  const refreshData = (await refreshRes.json()) as GoogleTokenRefreshResponse;

  if (!refreshRes.ok || !refreshData.access_token) {
    if (refreshData.error === 'invalid_grant') {
      await supabaseAdmin
        .from('connected_accounts')
        .update({ status: 'revoked' })
        .eq('id', accountId);
    }
    throw new Error(
      refreshData.error_description ||
        refreshData.error ||
        `Failed to refresh Google access token for account ${accountId}`,
    );
  }

  const newExpiresAt =
    typeof refreshData.expires_in === 'number'
      ? new Date(Date.now() + refreshData.expires_in * 1000).toISOString()
      : null;

  const { error: updateError } = await supabaseAdmin.rpc('upsert_oauth_tokens', {
    p_account_id: accountId,
    p_refresh_token: null,
    p_access_token: refreshData.access_token,
    p_expires_at: newExpiresAt,
  });

  if (updateError) {
    throw new Error(
      `Failed to persist refreshed access token for account ${accountId}: ${updateError.message}`,
    );
  }

  return refreshData.access_token;
}

/**
 * Encapsulates paginated Google Classroom REST API calls for a single access token.
 */
class GoogleClassroomAdapter {
  private readonly baseUrl = 'https://classroom.googleapis.com/v1';

  constructor(private readonly accessToken: string) {}

  private async getJson<T>(url: string): Promise<T> {
    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
      },
    });

    if (!res.ok) {
      const errorText = await res.text();
      throw new Error(`Google Classroom API error (${res.status}): ${errorText}`);
    }

    return (await res.json()) as T;
  }

  async fetchActiveCourses(): Promise<GoogleCourse[]> {
    const courses: GoogleCourse[] = [];
    let pageToken: string | undefined;

    do {
      const params = new URLSearchParams({
        studentId: 'me',
        courseStates: 'ACTIVE',
        pageSize: '100',
      });
      if (pageToken) {
        params.set('pageToken', pageToken);
      }

      const data = await this.getJson<GoogleCoursesListResponse>(
        `${this.baseUrl}/courses?${params.toString()}`,
      );
      if (data.courses) {
        courses.push(...data.courses);
      }
      pageToken = data.nextPageToken;
    } while (pageToken);

    return courses;
  }

  async fetchCourseWork(externalCourseId: string): Promise<GoogleCourseWork[]> {
    const items: GoogleCourseWork[] = [];
    let pageToken: string | undefined;

    do {
      const params = new URLSearchParams({
        courseWorkStates: 'PUBLISHED',
        pageSize: '100',
      });
      if (pageToken) {
        params.set('pageToken', pageToken);
      }

      const data = await this.getJson<GoogleCourseWorkListResponse>(
        `${this.baseUrl}/courses/${encodeURIComponent(externalCourseId)}/courseWork?${params.toString()}`,
      );
      if (data.courseWork) {
        items.push(...data.courseWork);
      }
      pageToken = data.nextPageToken;
    } while (pageToken);

    return items;
  }

  async fetchMySubmissions(externalCourseId: string): Promise<GoogleStudentSubmission[]> {
    const submissions: GoogleStudentSubmission[] = [];
    let pageToken: string | undefined;

    do {
      const params = new URLSearchParams({
        userId: 'me',
        pageSize: '100',
      });
      if (pageToken) {
        params.set('pageToken', pageToken);
      }

      const data = await this.getJson<GoogleStudentSubmissionsListResponse>(
        `${this.baseUrl}/courses/${encodeURIComponent(externalCourseId)}/courseWork/-/studentSubmissions?${params.toString()}`,
      );
      if (data.studentSubmissions) {
        submissions.push(...data.studentSubmissions);
      }
      pageToken = data.nextPageToken;
    } while (pageToken);

    return submissions;
  }
}

function parseDueAtIso(dueDate?: GoogleDate, dueTime?: GoogleTimeOfDay): string | null {
  if (!dueDate) {
    return null;
  }

  const hours = dueTime ? (dueTime.hours ?? 0) : 23;
  const minutes = dueTime ? (dueTime.minutes ?? 0) : 59;
  const seconds = dueTime ? (dueTime.seconds ?? 0) : 59;

  const utcMs = Date.UTC(dueDate.year, dueDate.month - 1, dueDate.day, hours, minutes, seconds);
  return new Date(utcMs).toISOString();
}

function normalizeMaterials(rawMaterials?: GoogleMaterial[]): AssignmentMaterial[] {
  if (!rawMaterials || rawMaterials.length === 0) {
    return [];
  }

  const normalized: AssignmentMaterial[] = [];

  for (const item of rawMaterials) {
    if (item.driveFile?.driveFile) {
      normalized.push({
        type: 'drive_file',
        title: item.driveFile.driveFile.title ?? null,
        url: item.driveFile.driveFile.alternateLink ?? null,
        externalId: item.driveFile.driveFile.id ?? null,
      });
    } else if (item.youtubeVideo) {
      normalized.push({
        type: 'youtube_video',
        title: item.youtubeVideo.title ?? null,
        url: item.youtubeVideo.alternateLink ?? null,
        externalId: item.youtubeVideo.id ?? null,
      });
    } else if (item.link) {
      normalized.push({
        type: 'link',
        title: item.link.title ?? null,
        url: item.link.url ?? null,
        externalId: null,
      });
    } else if (item.form) {
      normalized.push({
        type: 'form',
        title: item.form.title ?? null,
        url: item.form.formUrl ?? null,
        externalId: null,
      });
    }
  }

  return normalized;
}

function computeSystemState(
  lmsState: LmsSubmissionState,
  dueAtIso: string | null,
  existingState: SystemState | undefined,
  nowMs: number,
): SystemState {
  if (lmsState === 'TURNED_IN') {
    return 'SUBMITTED';
  }

  if (existingState && PRESERVED_ACTIVE_SYSTEM_STATES.has(existingState)) {
    return existingState;
  }

  if (!dueAtIso) {
    return 'NO_DUE_DATE';
  }

  const dueMs = new Date(dueAtIso).getTime();
  if (dueMs < nowMs) {
    return 'OVERDUE';
  }

  if (dueMs - nowMs <= TWENTY_FOUR_HOURS_MS) {
    return 'PENDING';
  }

  return 'UPCOMING';
}

async function syncConnectedAccount(
  supabaseAdmin: SupabaseClient,
  account: ConnectedAccountRow,
  googleClientId: string,
  googleClientSecret: string,
): Promise<{ syncedCourses: number; syncedAssignments: number }> {
  const accessToken = await getValidAccessToken(
    supabaseAdmin,
    account.id,
    googleClientId,
    googleClientSecret,
  );

  const adapter = new GoogleClassroomAdapter(accessToken);
  const activeCourses = await adapter.fetchActiveCourses();

  let syncedCourses = 0;
  let syncedAssignments = 0;
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();

  for (const course of activeCourses) {
    const { data: upsertedCourse, error: courseError } = await supabaseAdmin
      .from('courses')
      .upsert(
        {
          user_id: account.user_id,
          connected_account_id: account.id,
          google_course_id: course.id,
          name: course.name,
          section: course.section ?? null,
          course_state: course.courseState ?? 'ACTIVE',
          alternate_link: course.alternateLink ?? null,
        },
        { onConflict: 'user_id,google_course_id' },
      )
      .select('id')
      .single<{ id: string }>();

    if (courseError || !upsertedCourse) {
      throw new Error(`Failed to upsert course ${course.id}: ${courseError?.message ?? 'unknown'}`);
    }

    syncedCourses += 1;

    const [courseWorkList, submissionsList] = await Promise.all([
      adapter.fetchCourseWork(course.id),
      adapter.fetchMySubmissions(course.id),
    ]);

    if (courseWorkList.length === 0) {
      continue;
    }

    const submissionByCourseWorkId = new Map<string, GoogleStudentSubmission>();
    for (const submission of submissionsList) {
      submissionByCourseWorkId.set(submission.courseWorkId, submission);
    }

    const { data: existingRows, error: existingError } = await supabaseAdmin
      .from('assignments')
      .select('google_coursework_id, system_state')
      .eq('user_id', account.user_id)
      .eq('course_id', upsertedCourse.id)
      .returns<ExistingAssignmentRow[]>();

    if (existingError) {
      throw new Error(`Failed to query existing assignments: ${existingError.message}`);
    }

    const existingStateMap = new Map<string, SystemState>();
    for (const row of existingRows ?? []) {
      existingStateMap.set(row.google_coursework_id, row.system_state);
    }

    const assignmentUpserts = courseWorkList.map((work) => {
      const submission = submissionByCourseWorkId.get(work.id);
      const lmsState: LmsSubmissionState = submission?.state ?? 'NEW';
      const dueAtIso = parseDueAtIso(work.dueDate, work.dueTime);
      const existingState = existingStateMap.get(work.id);
      const systemState = computeSystemState(lmsState, dueAtIso, existingState, nowMs);

      return {
        user_id: account.user_id,
        course_id: upsertedCourse.id,
        google_coursework_id: work.id,
        google_submission_id: submission?.id ?? null,
        title: work.title,
        description: work.description ?? null,
        alternate_link: work.alternateLink ?? null,
        due_at: dueAtIso,
        max_points: typeof work.maxPoints === 'number' ? work.maxPoints : null,
        materials: normalizeMaterials(work.materials),
        lms_submission_state: lmsState,
        system_state: systemState,
        last_synced_at: nowIso,
      };
    });

    const { error: upsertAssignmentsError } = await supabaseAdmin
      .from('assignments')
      .upsert(assignmentUpserts, { onConflict: 'user_id,google_coursework_id' });

    if (upsertAssignmentsError) {
      throw new Error(`Failed to upsert assignments: ${upsertAssignmentsError.message}`);
    }

    syncedAssignments += assignmentUpserts.length;
  }

  await supabaseAdmin
    .from('connected_accounts')
    .update({ last_synced_at: nowIso })
    .eq('id', account.id);

  return { syncedCourses, syncedAssignments };
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const supabaseServiceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const googleClientId = Deno.env.get('GOOGLE_CLIENT_ID');
    const googleClientSecret = Deno.env.get('GOOGLE_CLIENT_SECRET');

    if (
      !supabaseUrl ||
      !supabaseAnonKey ||
      !supabaseServiceRoleKey ||
      !googleClientId ||
      !googleClientSecret
    ) {
      return jsonResponse({ error: 'Server configuration error' }, 500);
    }

    const authHeader = req.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return jsonResponse({ error: 'Missing or invalid Authorization header' }, 401);
    }

    const bearerToken = authHeader.slice('Bearer '.length).trim();

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    let accountsToSync: ConnectedAccountRow[] = [];

    if (bearerToken === supabaseServiceRoleKey) {
      // Internal service_role call (e.g., from deadline-worker cron)
      let body: ServiceRoleSyncRequest;
      try {
        body = (await req.json()) as ServiceRoleSyncRequest;
      } catch {
        return jsonResponse({ error: 'Invalid JSON body' }, 400);
      }

      const rawAccountId = body.account_id ?? body.accountId;
      const accountId = typeof rawAccountId === 'string' ? rawAccountId.trim() : '';
      if (!accountId) {
        return jsonResponse({ error: 'Missing required field: account_id' }, 400);
      }

      const { data: account, error: accountError } = await supabaseAdmin
        .from('connected_accounts')
        .select('id, user_id, status')
        .eq('id', accountId)
        .eq('status', 'active')
        .maybeSingle<ConnectedAccountRow>();

      if (accountError) {
        return jsonResponse({ error: 'Failed to look up connected account' }, 500);
      }

      if (!account) {
        return jsonResponse({ error: 'Active connected account not found' }, 404);
      }

      accountsToSync = [account];
    } else {
      // Authenticated user JWT call
      const supabaseUserClient = createClient(supabaseUrl, supabaseAnonKey, {
        global: {
          headers: { Authorization: authHeader },
        },
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      });

      const {
        data: { user },
        error: authError,
      } = await supabaseUserClient.auth.getUser();

      if (authError || !user) {
        return jsonResponse({ error: 'Unauthorized' }, 401);
      }

      const { data: userAccounts, error: accountsError } = await supabaseAdmin
        .from('connected_accounts')
        .select('id, user_id, status')
        .eq('user_id', user.id)
        .eq('status', 'active')
        .returns<ConnectedAccountRow[]>();

      if (accountsError) {
        return jsonResponse({ error: 'Failed to fetch connected accounts' }, 500);
      }

      accountsToSync = userAccounts ?? [];
    }

    let totalSyncedCourses = 0;
    let totalSyncedAssignments = 0;

    for (const account of accountsToSync) {
      const result = await syncConnectedAccount(
        supabaseAdmin,
        account,
        googleClientId,
        googleClientSecret,
      );
      totalSyncedCourses += result.syncedCourses;
      totalSyncedAssignments += result.syncedAssignments;
    }

    return jsonResponse(
      {
        success: true,
        syncedCourses: totalSyncedCourses,
        syncedAssignments: totalSyncedAssignments,
      },
      200,
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unexpected server error';
    return jsonResponse({ error: message }, 500);
  }
});
