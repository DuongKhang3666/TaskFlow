import { useT } from '../../i18n/I18nProvider';
import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

/** A pulsing placeholder block; decorative, the surrounding `SkeletonRegion` announces loading. */
export function Skeleton({
  className,
  shape = 'rect',
}: {
  className?: string;
  /** `circle` swaps the kit's `rounded-md` for `rounded-full` (a class passed in `className` would lose). */
  shape?: 'rect' | 'circle';
}) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'animate-pulse bg-sunken motion-reduce:animate-none',
        shape === 'circle' ? 'rounded-full' : 'rounded-md',
        className,
      )}
    />
  );
}

/** Wraps skeletons: one polite "Loading…" announcement and `aria-busy` for assistive tech. */
export function SkeletonRegion({
  children,
  label,
  className,
}: {
  children: ReactNode;
  /** Already translated; defaults to "Loading…". */
  label?: string;
  className?: string;
}) {
  const t = useT();
  return (
    <div role="status" aria-busy="true" className={className}>
      <span className="sr-only">{label ?? t('common.loading')}</span>
      {children}
    </div>
  );
}

/** Columns of the workspace and board tiles. */
export const TILE_GRID =
  'grid grid-cols-1 gap-4 sm:grid-cols-[repeat(auto-fill,minmax(17rem,1fr))]';

/** Placeholder grid shaped like the workspace / board tiles. */
export function CardGridSkeleton({ count = 6 }: { count?: number }) {
  return (
    <SkeletonRegion>
      <div className={TILE_GRID} aria-hidden="true">
        {Array.from({ length: count }, (_, index) => (
          <Skeleton key={index} className="h-32" />
        ))}
      </div>
    </SkeletonRegion>
  );
}

/** Placeholder rows shaped like members / invitations. */
export function RowsSkeleton({ count = 3 }: { count?: number }) {
  return (
    <SkeletonRegion>
      <div className="flex flex-col gap-5" aria-hidden="true">
        {Array.from({ length: count }, (_, index) => (
          <div key={index} className="flex items-center gap-3">
            <Skeleton shape="circle" className="size-10 shrink-0" />
            <Skeleton className="h-5 max-w-md flex-1" />
            <Skeleton className="h-6 w-16" />
          </div>
        ))}
      </div>
    </SkeletonRegion>
  );
}

/** Placeholder for a whole workspace page: title, tabs and a card grid. */
export function WorkspacePageSkeleton() {
  return (
    <SkeletonRegion className="flex w-full flex-col gap-8 px-4 pt-6 sm:px-8 sm:pt-8">
      <div className="flex flex-col gap-3" aria-hidden="true">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-10 w-72 max-w-full" />
        <Skeleton className="h-6 w-56" />
      </div>
      <div className={TILE_GRID} aria-hidden="true">
        {Array.from({ length: 3 }, (_, index) => (
          <Skeleton key={index} className="h-32" />
        ))}
      </div>
    </SkeletonRegion>
  );
}
