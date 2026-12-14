import { Skeleton, SkeletonRegion } from '../../components/ui/Skeleton';
import { useT } from '../../i18n/I18nProvider';

const COLUMNS = [4, 2, 3] as const;

/** Loading state of the board page: header bar + three placeholder columns. */
export function BoardSkeleton() {
  const t = useT();
  return (
    <SkeletonRegion label={t('board.loading')} className="flex min-h-0 flex-1 flex-col bg-slate-50">
      <div aria-hidden="true" className="flex items-center gap-3 border-b border-black/5 px-4 py-3">
        <Skeleton className="size-9" />
        <Skeleton className="h-6 w-48" />
      </div>
      <div aria-hidden="true" className="flex gap-3 overflow-hidden p-3">
        {COLUMNS.map((cards, column) => (
          <div
            key={column}
            className="flex w-72 shrink-0 flex-col gap-2 rounded-xl bg-slate-100 p-2"
          >
            <Skeleton className="h-5 w-32" />
            {Array.from({ length: cards }, (_, index) => (
              // White card shapes: same pulse as `Skeleton`, still off under reduced motion.
              <div
                key={index}
                className="h-14 animate-pulse rounded-lg bg-white shadow-sm motion-reduce:animate-none"
              />
            ))}
          </div>
        ))}
      </div>
    </SkeletonRegion>
  );
}
