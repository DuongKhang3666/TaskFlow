import { Skeleton, SkeletonRegion } from '../../components/ui/Skeleton';
import { useT } from '../../i18n/I18nProvider';

const SIDE_SECTIONS = 3;

/** Body of the card modal while a card the board does not know yet loads (WP 3.6). */
export function CardModalSkeleton() {
  const t = useT();
  return (
    <SkeletonRegion label={t('card.modal.loading')}>
      <div aria-hidden="true" className="grid gap-8 md:grid-cols-[minmax(0,1fr)_14rem]">
        <div className="flex flex-col gap-6">
          <Skeleton className="h-8 w-3/4" />
          <div className="flex flex-col gap-2">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-16" />
          </div>
          <div className="flex flex-col gap-2">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-20" />
          </div>
        </div>
        <div className="flex flex-col gap-6">
          <Skeleton className="h-12" />
          {Array.from({ length: SIDE_SECTIONS }, (_, index) => (
            <div key={index} className="flex flex-col gap-2">
              <Skeleton className="h-3.5 w-20" />
              <Skeleton className="h-5 w-32" />
            </div>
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
