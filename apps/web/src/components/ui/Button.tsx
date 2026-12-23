import type { ButtonHTMLAttributes, ReactNode } from 'react';

type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[#D4FF33] text-[#09090B] font-semibold hover:bg-[#c6f020] active:bg-[#b5dd16] focus-visible:ring-[#D4FF33]/50',
  secondary:
    'bg-[#18181B] text-[#FAFAFA] border border-white/[0.08] hover:bg-[#222226] focus-visible:ring-white/25',
  outline:
    'bg-transparent text-[#FAFAFA] border border-white/[0.12] hover:border-white/[0.24] hover:bg-white/[0.04] focus-visible:ring-white/25',
  ghost:
    'bg-transparent text-zinc-400 hover:bg-white/[0.05] hover:text-[#FAFAFA] focus-visible:ring-white/20',
  danger:
    'bg-rose-500/15 text-rose-300 border border-rose-500/30 hover:bg-rose-500/25 focus-visible:ring-rose-500/40',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-xs rounded-lg gap-1.5',
  md: 'h-9 px-4 text-xs rounded-lg gap-2',
  lg: 'h-11 px-5 text-sm rounded-xl gap-2',
};

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  type = 'button',
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center font-medium transition focus-visible:outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-50 ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
