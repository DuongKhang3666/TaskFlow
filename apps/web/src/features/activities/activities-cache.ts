import type { ActivityDto, Paginated } from '@taskflow/shared';
import type { InfiniteData } from '@tanstack/react-query';

/**
 * Pure, React-free updates of an activity feed (`['board', boardId, 'activities']` or
 * `['card', cardId, 'activities']`, `InfiniteData<Paginated<ActivityDto>>`, newest first,
 * spec 6.4). Every function returns the SAME object when nothing changes (no re-render).
 *
 * Activities are immutable and only ever created by the server, so a feed only needs "insert
 * once, in order": an `activity:created` already in the feed (same `id`) is ignored.
 */
export type ActivityFeed = InfiniteData<Paginated<ActivityDto>, string | null>;

/** Newest first: `createdAt DESC, id DESC`, the order of the API (spec 7.2 indexes). */
export function compareActivities(a: ActivityDto, b: ActivityDto): number {
  const at = Date.parse(a.createdAt);
  const bt = Date.parse(b.createdAt);
  if (at !== bt) {
    return bt - at;
  }
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

/** Every activity of the loaded pages, newest first, without duplicates. */
export function feedActivities(feed: Pick<ActivityFeed, 'pages'>): ActivityDto[] {
  const seen = new Set<string>();
  const activities: ActivityDto[] = [];
  for (const page of feed.pages) {
    for (const activity of page.items) {
      if (!seen.has(activity.id)) {
        seen.add(activity.id);
        activities.push(activity);
      }
    }
  }
  return activities;
}

export function hasActivity(feed: Pick<ActivityFeed, 'pages'>, activityId: string): boolean {
  return feed.pages.some((page) => page.items.some((item) => item.id === activityId));
}

/**
 * Inserts a new activity at its place (usually the top of the first page). One older than every
 * loaded item while more pages exist on the server is left out: "load more" brings it, in order.
 * Cursors stay valid: they point at the last item of a page as the server returned it.
 */
export function insertActivity(feed: ActivityFeed, activity: ActivityDto): ActivityFeed {
  if (hasActivity(feed, activity.id)) {
    return feed;
  }
  const { pages } = feed;
  for (let index = 0; index < pages.length; index += 1) {
    const page = pages[index];
    if (!page) {
      continue;
    }
    const at = page.items.findIndex((item) => compareActivities(activity, item) < 0);
    const isLastPage = index === pages.length - 1;
    if (at === -1 && !(isLastPage && page.nextCursor === null)) {
      continue; // older than this whole page: it belongs further down
    }
    const items = [...page.items];
    items.splice(at === -1 ? items.length : at, 0, activity);
    const nextPages = [...pages];
    nextPages[index] = { ...page, items };
    return { ...feed, pages: nextPages };
  }
  return feed;
}

/** `insertActivity` for several activities (e.g. events received while the feed was loading). */
export function insertActivities(
  feed: ActivityFeed,
  activities: Iterable<ActivityDto>,
): ActivityFeed {
  let next = feed;
  for (const activity of activities) {
    next = insertActivity(next, activity);
  }
  return next;
}
