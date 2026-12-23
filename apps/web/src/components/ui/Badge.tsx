import type { ReactNode } from 'react';

type BadgeTone = 'neutral' | 'lime' | 'violet' | 'success' | 'warning' | 'danger' | 'blue';

interface BadgeProps {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'border-white/[0.08] bg-white/[0.04] text-zinc-300',
  lime: 'border-[#D4FF33]/30 bg-[#D4FF33]/10 text-[#D4FF33]',
  violet: 'border-[#8B5CF6]/30 bg-[#8B5CF6]/15 text-violet-300',
  blue: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
  success: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  warning: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  danger: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
};

export function Badge({ tone = 'neutral', children, className = '' }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${TONE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}
