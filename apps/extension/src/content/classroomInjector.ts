/**
 * Content Script: classroomInjector (`https://classroom.google.com/*`)
 *
 * Watches Google Classroom SPA navigation, matches the active assignment
 * against Supabase, and injects an isolated Shadow DOM "Academic Rescue"
 * widget with status badge, Rescue Now, Copy Draft, and Open Workspace.
 */

import {
  extractEdgeFunctionError,
  supabase,
  WEB_APP_ORIGIN,
  type ExtensionDatabase,
  type FunctionErrorPayload,
} from '../lib/supabase';

type AssignmentRow = ExtensionDatabase['public']['Tables']['assignments']['Row'];
type AiGenerationRow = ExtensionDatabase['public']['Tables']['ai_generations']['Row'];

const WIDGET_HOST_ID = 'academic-rescue-widget-host';

let lastUrl = '';
let lastTitle = '';
let evaluateTimer: number | null = null;

function extractCourseworkIdFromUrl(url: string): string | null {
  const match = url.match(/\/a\/([^/?#]+)/);
  const encoded = match?.[1];
  if (!encoded) {
    return null;
  }
  try {
    const normalized = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const decoded = atob(normalized).trim();
    return /^\d+$/.test(decoded) ? decoded : encoded;
  } catch {
    return encoded;
  }
}

function extractAssignmentTitleFromDom(): string | null {
  const headings = Array.from(document.querySelectorAll('h1'));
  for (const h1 of headings) {
    const text = h1.textContent?.trim();
    if (text && text.length > 1 && text !== 'Google Classroom') {
      return text;
    }
  }
  return null;
}

function removeWidget(): void {
  const existing = document.getElementById(WIDGET_HOST_ID);
  if (existing) {
    existing.remove();
  }
}

function getOrCreateShadowRoot(): ShadowRoot {
  let host = document.getElementById(WIDGET_HOST_ID);
  if (!host) {
    host = document.createElement('div');
    host.id = WIDGET_HOST_ID;
    host.style.position = 'fixed';
    host.style.bottom = '20px';
    host.style.right = '20px';
    host.style.zIndex = '2147483647';
    document.body.appendChild(host);
  }
  return host.shadowRoot ?? host.attachShadow({ mode: 'open' });
}

function getBadgeColors(state: string): { bg: string; fg: string; border: string } {
  switch (state) {
    case 'DRAFT_READY':
    case 'UNDER_REVIEW':
      return { bg: '#f5f3ff', fg: '#6d28d9', border: '#ddd6fe' };
    case 'AT_RISK':
    case 'OVERDUE':
    case 'FAILED':
      return { bg: '#fff1f2', fg: '#be123c', border: '#fecdd3' };
    case 'PENDING':
      return { bg: '#fffbeb', fg: '#b45309', border: '#fde68a' };
    case 'SUBMITTED':
      return { bg: '#ecfdf5', fg: '#047857', border: '#a7f3d0' };
    default:
      return { bg: '#f3f0ea', fg: '#52525b', border: '#e4e0d8' };
  }
}

function renderUnauthenticatedWidget(): void {
  const shadow = getOrCreateShadowRoot();
  shadow.replaceChildren();

  const style = document.createElement('style');
  style.textContent = `
    .card {
      width: 280px;
      background: #FAF8F5;
      border: 1px solid #E4E0D8;
      border-radius: 14px;
      padding: 14px;
      box-shadow: 0 12px 28px rgba(22, 22, 26, 0.12);
      font-family: system-ui, -apple-system, sans-serif;
      color: #16161A;
    }
    .title { font-size: 13px; font-weight: 600; margin: 0 0 6px; }
    .desc { font-size: 12px; color: #52525B; margin: 0 0 10px; line-height: 1.4; }
    .btn {
      display: inline-block;
      background: #1D4ED8;
      color: #ffffff;
      text-decoration: none;
      font-size: 12px;
      font-weight: 500;
      padding: 7px 12px;
      border-radius: 8px;
    }
  `;

  const card = document.createElement('div');
  card.className = 'card';

  const title = document.createElement('p');
  title.className = 'title';
  title.textContent = 'Academic Rescue';

  const desc = document.createElement('p');
  desc.className = 'desc';
  desc.textContent = 'Sign in on Academic Rescue to view or generate drafts for this assignment.';

  const link = document.createElement('a');
  link.className = 'btn';
  link.href = `${WEB_APP_ORIGIN}/login`;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.textContent = 'Sign in';

  card.append(title, desc, link);
  shadow.append(style, card);
}

function renderAssignmentWidget(
  assignment: AssignmentRow,
  generation: AiGenerationRow | null,
): void {
  const shadow = getOrCreateShadowRoot();
  shadow.replaceChildren();

  const badgeColors = getBadgeColors(assignment.system_state);
  const draftText = generation?.edited_content ?? generation?.generated_content ?? '';
  const hasDraft =
    (assignment.system_state === 'DRAFT_READY' ||
      assignment.system_state === 'UNDER_REVIEW') &&
    draftText.length > 0;
  const canRescue =
    assignment.system_state === 'PENDING' ||
    assignment.system_state === 'AT_RISK' ||
    assignment.system_state === 'FAILED';

  const style = document.createElement('style');
  style.textContent = `
    .card {
      width: 300px;
      background: #FAF8F5;
      border: 1px solid #E4E0D8;
      border-radius: 14px;
      padding: 14px;
      box-shadow: 0 12px 28px rgba(22, 22, 26, 0.12);
      font-family: system-ui, -apple-system, sans-serif;
      color: #16161A;
    }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 8px;
    }
    .brand { font-size: 12px; font-weight: 700; color: #1D4ED8; }
    .badge {
      font-size: 11px;
      font-weight: 600;
      padding: 2px 8px;
      border-radius: 9999px;
      border: 1px solid ${badgeColors.border};
      background: ${badgeColors.bg};
      color: ${badgeColors.fg};
    }
    .title {
      font-size: 13px;
      font-weight: 600;
      margin: 0 0 10px;
      line-height: 1.35;
      color: #16161A;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .btn {
      border: none;
      cursor: pointer;
      font-size: 12px;
      font-weight: 500;
      padding: 7px 11px;
      border-radius: 8px;
      text-decoration: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .btn-primary { background: #1D4ED8; color: #ffffff; }
    .btn-primary:disabled { opacity: 0.6; cursor: not-allowed; }
    .btn-secondary { background: #ffffff; color: #16161A; border: 1px solid #E4E0D8; }
    .error {
      margin-top: 8px;
      font-size: 11px;
      color: #be123c;
      background: #fff1f2;
      border: 1px solid #fecdd3;
      border-radius: 6px;
      padding: 6px 8px;
    }
  `;

  const card = document.createElement('div');
  card.className = 'card';

  const header = document.createElement('div');
  header.className = 'header';

  const brand = document.createElement('span');
  brand.className = 'brand';
  brand.textContent = 'Academic Rescue';

  const badge = document.createElement('span');
  badge.className = 'badge';
  badge.textContent = assignment.system_state;

  header.append(brand, badge);

  const title = document.createElement('p');
  title.className = 'title';
  title.textContent = assignment.title;

  const actions = document.createElement('div');
  actions.className = 'actions';

  const errorBox = document.createElement('div');
  errorBox.className = 'error';
  errorBox.style.display = 'none';

  if (canRescue) {
    const rescueBtn = document.createElement('button');
    rescueBtn.type = 'button';
    rescueBtn.className = 'btn btn-primary';
    rescueBtn.textContent = 'Rescue Now';
    rescueBtn.addEventListener('click', async () => {
      rescueBtn.disabled = true;
      rescueBtn.textContent = 'Generating...';
      errorBox.style.display = 'none';

      const { data, error } = await supabase.functions.invoke<
        { success?: boolean } & FunctionErrorPayload
      >('generate-rescue', {
        body: { assignment_id: assignment.id },
      });

      if (error || data?.error) {
        const msg = await extractEdgeFunctionError(error, data, 'Rescue failed.');
        errorBox.textContent = msg;
        errorBox.style.display = 'block';
        rescueBtn.disabled = false;
        rescueBtn.textContent = 'Rescue Now';
        return;
      }

      await evaluateCurrentPage(true);
    });
    actions.appendChild(rescueBtn);
  }

  if (hasDraft) {
    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'btn btn-primary';
    copyBtn.textContent = 'Copy Draft';
    copyBtn.addEventListener('click', async () => {
      await navigator.clipboard.writeText(draftText);
      copyBtn.textContent = 'Copied!';
      window.setTimeout(() => {
        copyBtn.textContent = 'Copy Draft';
      }, 2000);
    });
    actions.appendChild(copyBtn);
  }

  const workspaceLink = document.createElement('a');
  workspaceLink.className = 'btn btn-secondary';
  workspaceLink.href = `${WEB_APP_ORIGIN}/workspace/${assignment.id}`;
  workspaceLink.target = '_blank';
  workspaceLink.rel = 'noopener noreferrer';
  workspaceLink.textContent = 'Open Workspace';
  actions.appendChild(workspaceLink);

  card.append(header, title, actions, errorBox);
  shadow.append(style, card);
}

async function evaluateCurrentPage(force = false): Promise<void> {
  const currentUrl = window.location.href;
  const isAssignmentRoute = /\/c\/[^/]+\/a\/[^/]+/.test(currentUrl);
  const pageTitle = extractAssignmentTitleFromDom();

  if (!isAssignmentRoute) {
    lastUrl = currentUrl;
    lastTitle = '';
    removeWidget();
    return;
  }

  if (!force && currentUrl === lastUrl && (pageTitle ?? '') === lastTitle) {
    return;
  }

  lastUrl = currentUrl;
  lastTitle = pageTitle ?? '';

  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session?.user) {
    renderUnauthenticatedWidget();
    return;
  }

  const courseworkId = extractCourseworkIdFromUrl(currentUrl);
  let matchedAssignment: AssignmentRow | null = null;

  if (courseworkId) {
    const { data } = await supabase
      .from('assignments')
      .select('*')
      .eq('user_id', session.user.id)
      .eq('google_coursework_id', courseworkId)
      .maybeSingle();
    matchedAssignment = data ?? null;
  }

  if (!matchedAssignment && pageTitle) {
    const { data } = await supabase
      .from('assignments')
      .select('*')
      .eq('user_id', session.user.id)
      .ilike('title', pageTitle)
      .limit(1)
      .maybeSingle();
    matchedAssignment = data ?? null;
  }

  if (!matchedAssignment) {
    removeWidget();
    return;
  }

  const { data: generation } = await supabase
    .from('ai_generations')
    .select('*')
    .eq('assignment_id', matchedAssignment.id)
    .maybeSingle();

  renderAssignmentWidget(matchedAssignment, generation ?? null);
}

function scheduleEvaluation(): void {
  if (evaluateTimer !== null) {
    window.clearTimeout(evaluateTimer);
  }
  evaluateTimer = window.setTimeout(() => {
    void evaluateCurrentPage();
  }, 400);
}

const observer = new MutationObserver(() => {
  scheduleEvaluation();
});

observer.observe(document.body, {
  childList: true,
  subtree: true,
});

window.setInterval(() => {
  if (window.location.href !== lastUrl) {
    scheduleEvaluation();
  }
}, 1000);

void evaluateCurrentPage();
