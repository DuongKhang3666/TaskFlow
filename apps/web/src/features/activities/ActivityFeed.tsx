import type { ActivityDto, Paginated } from '@taskflow/shared';
import type { InfiniteData, UseInfiniteQueryResult } from '@tanstack/react-query';
import { useMemo } from 'react';
import { Skeleton, SkeletonRegion } from '../../components/ui/Skeleton';
import { translateApiError } from '../../i18n/error-messages';
import { useT } from '../../i18n/I18nProvider';
import { ActivityIcon } from '../boards/icons';
import { LoadMore } from '../boards/LoadMore';
import { feedActivities } from './activities-cache';
import { ActivityItem } from './ActivityItem';

const SKELETON_ROWS = 4;

/** Placeholder rows while the first page loads (same layout as `ActivityItem`). */
function ActivitySkeleton() {
  const t = useT();
  return (
    <SkeletonRegion label={t('activity.loading')} className="flex flex-col gap-4">
      {Array.from({ length: SKELETON_ROWS }, (_, index) => (
        <div key={index} aria-hidden="true" className="flex gap-3">
          {/* Round clip: the kit's `rounded-md` wins over `rounded-full` in the CSS order. */}
          <div className="size-8 shrink-0 overflow-hidden rounded-full">
            <Skeleton className="size-full" />
          </div>
          <div className="flex flex-1 flex-col gap-1.5 pt-1">
            <Skeleton className="h-3.5 w-11/12" />
            <Skeleton className="h-3 w-20" />
          </div>
        </div>
      ))}
    </SkeletonRegion>
  );
}

export interface ActivityFeedProps {
  query: UseInfiniteQueryResult<InfiniteData<Paginated<ActivityDto>>>;
  /** Already translated empty-state text (and an optional second line). */
  empty: string;
  emptyHint?: string;
  /**
   * Path (with search) of the card named in a line, or `null` (card gone, or already open). A
   * string, so the memoised lines do not re-render when the feed does.
   */
  cardLinkOf: (activity: ActivityDto) => string | null;
}

/**
 * Activity list shared by the board panel and the card tab: skeleton, error with retry, empty
 * state, the lines newest first (US-ACT-01 AC4) and "load more" (20 per page).
 */
export function ActivityFeed({ query, empty, emptyHint, cardLinkOf }: ActivityFeedProps) {
  const t = useT();
  const activities = useMemo(() => (query.data ? feedActivities(query.data) : []), [query.data]);

  if (query.isPending) {
    return <ActivitySkeleton />;
  }
  if (query.isError && activities.length === 0) {
    return (
      <div role="alert" className="flex flex-col items-start gap-1 text-sm text-red-700">
        <span className="font-medium">{t('activity.loadError')}</span>
        <span>{translateApiError(t, query.error)}</span>
        <button
          type="button"
          onClick={() => void query.refetch()}
          className="font-medium underline focus-visible:outline-2 focus-visible:outline-blue-600"
        >
          {t('common.retry')}
        </button>
      </div>
    );
  }
  if (activities.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-slate-300 px-4 py-8 text-center">
        <span className="text-slate-500">
          <ActivityIcon width={24} height={24} />
        </span>
        <p className="text-sm font-medium text-slate-800">{empty}</p>
        {emptyHint ? <p className="text-xs text-slate-600">{emptyHint}</p> : null}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <ol aria-label={t('activity.listLabel')} className="flex flex-col gap-4">
        {activities.map((activity) => (
          <ActivityItem key={activity.id} activity={activity} cardLink={cardLinkOf(activity)} />
        ))}
      </ol>
      <LoadMore query={query} label={t('activity.loadMore')} />
    </div>
  );
}
