import type { ActivityDto, BoardDetailDto } from '@taskflow/shared';
import type { QueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../lib/query-keys';
import { type ActivityFeed, insertActivities, insertActivity } from './activities-cache';

/**
 * Keeps the activity feeds of ONE open board live (US-ACT-01 AC3, spec 6.4). React-free; started
 * by the board realtime sync, which already dropped duplicate `eventId`s.
 *
 * - `activity:created` goes to the top of `['board', boardId, 'activities']` and, when it has a
 *   `cardId`, of `['card', cardId, 'activities']`, if those feeds are cached (an unopened feed is
 *   simply loaded fresh later). A feed that already has the id is left alone.
 * - A feed GET running when the event arrives may answer without it (it read the database
 *   first): the event is kept and inserted again into the answer.
 * - After a (re-)join, feeds loaded before the ack may have missed events: they are refetched.
 *
 * Unlike the other room events, an activity caused by this tab is NOT dropped as an echo: the
 * client never creates activities optimistically, so the server's copy is the only one.
 */
export interface ActivitySync {
  apply: (activity: ActivityDto) => void;
  refreshOlderThan: (time: number) => void;
  dispose: () => void;
}

type FeedKey = readonly unknown[];

function isActivityFeedKey(key: readonly unknown[]): boolean {
  return key.length === 3 && key[2] === 'activities';
}

function feedHasBoard(feed: ActivityFeed | undefined, boardId: string): boolean {
  return feed?.pages.some((page) => page.items.some((item) => item.boardId === boardId)) ?? false;
}

export function startActivitySync(queryClient: QueryClient, boardId: string): ActivitySync {
  const queryCache = queryClient.getQueryCache();
  const boardKey = queryKeys.boardActivities(boardId);
  /** Events received while their feed was fetching, by query hash. */
  const pending = new Map<string, ActivityDto[]>();

  const hashOf = (key: FeedKey) => JSON.stringify(key);

  const applyTo = (key: FeedKey, activity: ActivityDto) => {
    if (queryClient.getQueryState(key)?.fetchStatus === 'fetching') {
      const hash = hashOf(key);
      pending.set(hash, [...(pending.get(hash) ?? []), activity]);
    }
    const feed = queryClient.getQueryData<ActivityFeed>(key);
    if (!feed) {
      return;
    }
    const next = insertActivity(feed, activity);
    if (next !== feed) {
      queryClient.setQueryData<ActivityFeed>(key, next);
    }
  };

  const apply = (activity: ActivityDto) => {
    if (activity.boardId !== boardId) {
      return;
    }
    applyTo(boardKey, activity);
    if (activity.cardId !== null) {
      applyTo(queryKeys.cardActivities(activity.cardId), activity);
    }
  };

  const unsubscribe = queryCache.subscribe((event) => {
    if (event.type !== 'updated' || pending.size === 0) {
      return;
    }
    const { query, action } = event;
    if (!isActivityFeedKey(query.queryKey) || query.state.fetchStatus !== 'idle') {
      return;
    }
    const hash = hashOf(query.queryKey);
    const activities = pending.get(hash);
    if (!activities) {
      return;
    }
    pending.delete(hash);
    if (action.type !== 'success') {
      return; // failed or cancelled: the feed kept its previous data (with the events applied)
    }
    const feed = queryClient.getQueryData<ActivityFeed>(query.queryKey);
    if (feed) {
      const next = insertActivities(feed, activities);
      if (next !== feed) {
        queryClient.setQueryData<ActivityFeed>(query.queryKey, next);
      }
    }
  });

  const refreshOlderThan = (time: number) => {
    const board = queryClient.getQueryData<BoardDetailDto>(queryKeys.board(boardId));
    const cardIds = new Set(board?.cards.map((card) => card.id));
    for (const query of queryCache.findAll({ predicate: (q) => isActivityFeedKey(q.queryKey) })) {
      const [scope, id] = query.queryKey;
      const ofThisBoard =
        (scope === 'board' && id === boardId) ||
        (scope === 'card' &&
          typeof id === 'string' &&
          (cardIds.has(id) ||
            feedHasBoard(queryClient.getQueryData<ActivityFeed>(query.queryKey), boardId)));
      if (ofThisBoard && query.state.data !== undefined && query.state.dataUpdatedAt < time) {
        void queryClient.invalidateQueries({ queryKey: query.queryKey, exact: true });
      }
    }
  };

  return {
    apply,
    refreshOlderThan,
    dispose: () => {
      pending.clear();
      unsubscribe();
    },
  };
}
