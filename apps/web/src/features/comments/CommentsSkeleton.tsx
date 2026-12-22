import { Skeleton, SkeletonRegion } from '../../components/ui/Skeleton';
import { useT } from '../../i18n/I18nProvider';

const ROWS = 3;

/** Placeholder comments while the first page loads (same layout as `CommentItem`, WP 3.6). */
export function CommentsSkeleton() {
  const t = useT();
  return (
    <SkeletonRegion label={t('comment.loading')} className="flex flex-col gap-5">
      {Array.from({ length: ROWS }, (_, index) => (
        <div key={index} aria-hidden="true" className="flex gap-3">
          <Skeleton shape="circle" className="size-8 shrink-0" />
          <div className="flex flex-1 flex-col gap-1.5">
            <Skeleton className="h-3.5 w-32" />
            <Skeleton className="h-3.5 w-4/5" />
          </div>
        </div>
      ))}
    </SkeletonRegion>
  );
}
