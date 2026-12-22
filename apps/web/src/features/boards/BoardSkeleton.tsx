import { LIST_COLOR_CYCLE } from '@taskflow/shared';
import { Skeleton, SkeletonRegion } from '../../components/ui/Skeleton';
import { useT } from '../../i18n/I18nProvider';

/** Title widths per card, so the placeholder has the rhythm of a real board. */
const COLUMNS: ReadonlyArray<readonly string[]> = [
  ['w-3/5', 'w-4/5', 'w-2/3'],
  ['w-4/5', 'w-1/2'],
  ['w-2/3', 'w-3/4', 'w-1/2'],
];

/** Loading state of the board page: the title, then lists in their colors with blank cards. */
export function BoardSkeleton() {
  const t = useT();
  return (
    <SkeletonRegion label={t('board.loading')} className="flex min-h-0 flex-1 flex-col">
      <div
        aria-hidden="true"
        className="flex flex-col gap-2.5 px-4 pt-5 pb-5 sm:px-8 sm:pt-7 sm:pb-6"
      >
        <Skeleton className="h-3.5 w-28" />
        <Skeleton className="h-8 w-60" />
      </div>
      <div aria-hidden="true" className="flex gap-5 overflow-hidden px-4 sm:px-8">
        {COLUMNS.map((cards, column) => (
          <div
            key={column}
            data-tone={LIST_COLOR_CYCLE[column]}
            className="flex w-60 shrink-0 animate-pulse flex-col gap-2.5 motion-reduce:animate-none"
          >
            <div className="h-[42px] rounded-[10px] bg-tone opacity-60" />
            {cards.map((width, index) => (
              <div
                key={index}
                className="flex h-[84px] flex-col gap-2.5 rounded-[10px] bg-tone-soft p-3.5"
              >
                <div className={`h-3.5 rounded bg-tone opacity-25 ${width}`} />
                <div className="h-3 w-1/3 rounded bg-tone opacity-15" />
              </div>
            ))}
          </div>
        ))}
      </div>
    </SkeletonRegion>
  );
}
