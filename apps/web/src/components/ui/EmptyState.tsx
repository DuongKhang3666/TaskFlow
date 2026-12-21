import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';
import { EmptyBoardIllustration } from './illustrations';

export function EmptyState({
  title,
  description,
  icon,
  action,
  className,
}: {
  title: string;
  description?: string;
  /** Drawing above the title (see `illustrations.tsx`); `null` leaves it out. */
  icon?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  const drawing = icon === undefined ? <EmptyBoardIllustration /> : icon;
  return (
    <div className={cn('flex flex-col items-center px-4 py-10 text-center', className)}>
      {drawing ? <div className="mb-6 text-muted">{drawing}</div> : null}
      <h2 className="text-xl font-bold text-ink">{title}</h2>
      {description ? (
        <p className="mt-2 max-w-md text-[15px] leading-relaxed text-muted">{description}</p>
      ) : null}
      {action ? <div className="mt-6">{action}</div> : null}
    </div>
  );
}
