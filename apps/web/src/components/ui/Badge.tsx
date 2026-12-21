import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

const TONES = {
  neutral: 'bg-sunken text-ink',
  blue: 'bg-brand-soft text-brand-ink',
  green: 'bg-success-soft text-success-ink',
  amber: 'bg-warning-soft text-warning-ink',
  red: 'bg-danger-soft text-danger-ink',
  purple: 'bg-brand-soft text-brand-ink',
} as const;

export type BadgeTone = keyof typeof TONES;

export function Badge({
  tone = 'neutral',
  children,
  className,
}: {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-md px-2 py-0.5 text-[13px] font-medium',
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
