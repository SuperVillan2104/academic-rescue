import { memo, useEffect, useState } from 'react';
import { formatDeadlineCountdown } from '../lib/assignmentUtils';

// Single shared 60s ticker so the Dashboard never spawns N timers or re-renders every row tree.
const listeners = new Set<(nowMs: number) => void>();
let sharedTimerId: number | null = null;

function subscribeTicker(listener: (nowMs: number) => void): () => void {
  listeners.add(listener);
  if (sharedTimerId === null) {
    sharedTimerId = window.setInterval(() => {
      const now = Date.now();
      for (const fn of listeners) {
        fn(now);
      }
    }, 60_000);
  }

  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && sharedTimerId !== null) {
      window.clearInterval(sharedTimerId);
      sharedTimerId = null;
    }
  };
}

interface LiveCountdownProps {
  dueAt: string | null;
  isSubmitted: boolean;
}

export const LiveCountdown = memo(function LiveCountdown({
  dueAt,
  isSubmitted,
}: LiveCountdownProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!dueAt || isSubmitted) {
      return;
    }
    return subscribeTicker(setNowMs);
  }, [dueAt, isSubmitted]);

  const { text, isUrgent, isExpired } = formatDeadlineCountdown(
    dueAt,
    nowMs,
    isSubmitted,
  );

  const colorClass = isSubmitted
    ? 'text-zinc-500'
    : isExpired
      ? 'text-rose-400 font-medium'
      : isUrgent
        ? 'text-[#D4FF33] font-medium'
        : 'text-zinc-300';

  return <span className={`font-mono-num text-xs ${colorClass}`}>{text}</span>;
});
