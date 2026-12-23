import type { SystemState } from '@academic-rescue/shared';

const SUBMITTED_LMS_STATES: ReadonlySet<string> = new Set(['TURNED_IN', 'RETURNED']);

export function isAssignmentSubmitted(assignment: {
  system_state: SystemState;
  lms_submission_state: string;
}): boolean {
  return (
    assignment.system_state === 'SUBMITTED' ||
    SUBMITTED_LMS_STATES.has(assignment.lms_submission_state)
  );
}

/**
 * Computes urgency rank for Dashboard sorting:
 *   0: Unsubmitted & AT_RISK
 *   1: Unsubmitted & has due_at (sorted by closest deadline)
 *   2: Draft Ready / Under Review
 *   3: Other pending / no due date
 *   4: Submitted / Graded
 */
export function getUrgencyPriority(
  assignment: {
    system_state: SystemState;
    lms_submission_state: string;
    due_at: string | null;
  },
  hasDraftReady: boolean,
): number {
  if (isAssignmentSubmitted(assignment)) {
    return 4;
  }
  if (assignment.system_state === 'AT_RISK') {
    return 0;
  }
  if (hasDraftReady || assignment.system_state === 'DRAFT_READY' || assignment.system_state === 'UNDER_REVIEW') {
    return 2;
  }
  if (assignment.due_at !== null) {
    return 1;
  }
  return 3;
}

export function sortAssignmentsByUrgency<
  T extends {
    system_state: SystemState;
    lms_submission_state: string;
    due_at: string | null;
    id: string;
  },
>(items: T[], draftReadyIds: ReadonlySet<string>): T[] {
  return [...items].sort((a, b) => {
    const prioA = getUrgencyPriority(a, draftReadyIds.has(a.id));
    const prioB = getUrgencyPriority(b, draftReadyIds.has(b.id));
    if (prioA !== prioB) {
      return prioA - prioB;
    }

    const dueA = a.due_at ? new Date(a.due_at).getTime() : Number.POSITIVE_INFINITY;
    const dueB = b.due_at ? new Date(b.due_at).getTime() : Number.POSITIVE_INFINITY;
    if (dueA !== dueB) {
      return dueA - dueB;
    }

    return a.id.localeCompare(b.id);
  });
}

export function formatDeadlineCountdown(
  dueAt: string | null,
  nowMs: number,
  isSubmitted: boolean,
): { text: string; isUrgent: boolean; isExpired: boolean } {
  if (!dueAt) {
    return { text: 'No due date', isUrgent: false, isExpired: false };
  }

  const dueDate = new Date(dueAt);
  const dueMs = dueDate.getTime();
  if (Number.isNaN(dueMs)) {
    return { text: 'Invalid date', isUrgent: false, isExpired: false };
  }

  if (isSubmitted) {
    return {
      text: dueDate.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
      isUrgent: false,
      isExpired: false,
    };
  }

  const diffMs = dueMs - nowMs;
  if (diffMs <= 0) {
    const absMinutes = Math.max(1, Math.floor(Math.abs(diffMs) / 60_000));
    const hours = Math.floor(absMinutes / 60);
    const days = Math.floor(hours / 24);
    if (days > 0) {
      return { text: `Expired ${days}d ago`, isUrgent: true, isExpired: true };
    }
    if (hours > 0) {
      return { text: `Expired ${hours}h ago`, isUrgent: true, isExpired: true };
    }
    return { text: `Expired ${absMinutes}m ago`, isUrgent: true, isExpired: true };
  }

  const totalMinutes = Math.floor(diffMs / 60_000);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  // Check if due tomorrow in local calendar
  const nowDate = new Date(nowMs);
  const tomorrow = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() + 1);
  const dayAfter = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() + 2);
  if (dueDate >= tomorrow && dueDate < dayAfter && hours >= 12) {
    return { text: 'Due tomorrow', isUrgent: false, isExpired: false };
  }

  if (days > 0) {
    return { text: `${days}d ${hours}h left`, isUrgent: days <= 1, isExpired: false };
  }
  if (hours > 0) {
    return { text: `${hours}h ${minutes}m left`, isUrgent: hours < 6, isExpired: false };
  }
  return { text: `${Math.max(1, minutes)}m left`, isUrgent: true, isExpired: false };
}
