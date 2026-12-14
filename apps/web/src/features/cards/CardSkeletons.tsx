import { Skeleton, SkeletonRegion } from '../../components/ui/Skeleton';
import { useT } from '../../i18n/I18nProvider';

const SIDEBAR_BUTTONS = 4;

/** Body of the card modal while a card the board does not know yet loads (WP 3.6). */
export function CardModalSkeleton() {
  const t = useT();
  return (
    <SkeletonRegion label={t('card.modal.loading')}>
      <div aria-hidden="true" className="grid gap-6 md:grid-cols-[minmax(0,1fr)_15rem]">
        <div className="flex flex-col gap-6">
          <div className="flex gap-6">
            <div className="flex flex-col gap-1.5">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-7 w-28" />
            </div>
            <div className="flex flex-col gap-1.5">
              <Skeleton className="h-3 w-16" />
              <Skeleton className="h-7 w-24" />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-16" />
          </div>
          <div className="flex flex-col gap-2">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-20" />
          </div>
        </div>
        <div className="flex flex-col gap-2">
          {Array.from({ length: SIDEBAR_BUTTONS }, (_, index) => (
            <Skeleton key={index} className="h-9" />
          ))}
        </div>
      </div>
    </SkeletonRegion>
  );
}

/** Description placeholder while `GET /cards/:cardId` loads. */
export function DescriptionSkeleton() {
  const t = useT();
  return (
    <SkeletonRegion label={t('card.description.loading')} className="flex flex-col gap-2">
      <Skeleton className="h-3.5 w-full" />
      <Skeleton className="h-3.5 w-4/5" />
    </SkeletonRegion>
  );
}
