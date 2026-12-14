import type { ActivityDto, Paginated } from '@taskflow/shared';
import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { queryKeys } from '../../lib/query-keys';
import type { ActivityFeed } from './activities-cache';
import { type ActivitySync, startActivitySync } from './activity-sync';

const BOARD = '00000000-0000-4000-8000-0000000000b1';
const OTHER_BOARD = '00000000-0000-4000-8000-0000000000b2';
const CARD = '00000000-0000-4000-8000-0000000000c1';
const T0 = Date.parse('2026-06-01T12:00:00.000Z');

function activity(id: string, seconds: number, overrides: Partial<ActivityDto> = {}): ActivityDto {
  return {
    id,
    type: 'CARD_COMPLETED',
    actor: null,
    boardId: BOARD,
    cardId: null,
    data: {},
    createdAt: new Date(T0 + seconds * 1000).toISOString(),
    ...overrides,
  };
}

function feedOf(items: ActivityDto[]): ActivityFeed {
  return { pages: [{ items, nextCursor: null }], pageParams: [null] };
}

const idsOf = (feed: ActivityFeed | undefined) =>
  feed?.pages.flatMap((page) => page.items.map((item) => item.id));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('startActivitySync', () => {
  let queryClient: QueryClient;
  let sync: ActivitySync;
  const boardKey = queryKeys.boardActivities(BOARD);
  const cardKey = queryKeys.cardActivities(CARD);

  beforeEach(() => {
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    sync = startActivitySync(queryClient, BOARD);
  });

  afterEach(() => {
    sync.dispose();
    queryClient.clear();
  });

  const fetchFeed = (key: readonly unknown[], answer: Promise<Paginated<ActivityDto>>) =>
    queryClient.fetchInfiniteQuery({
      queryKey: key,
      queryFn: () => answer,
      initialPageParam: null as string | null,
      getNextPageParam: (last: Paginated<ActivityDto>) => last.nextCursor,
    });

  it('prepends to the cached board and card feeds', () => {
    queryClient.setQueryData(boardKey, feedOf([activity('a', 1)]));
    queryClient.setQueryData(cardKey, feedOf([]));
    sync.apply(activity('b', 2, { cardId: CARD }));
    expect(idsOf(queryClient.getQueryData(boardKey))).toEqual(['b', 'a']);
    expect(idsOf(queryClient.getQueryData(cardKey))).toEqual(['b']);
  });

  it('keeps the same cache object for a known activity', () => {
    const feed = feedOf([activity('a', 1)]);
    queryClient.setQueryData(boardKey, feed);
    sync.apply(activity('a', 1));
    expect(queryClient.getQueryData(boardKey)).toBe(feed);
  });

  it('ignores another board and feeds that are not cached', () => {
    const feed = feedOf([]);
    queryClient.setQueryData(boardKey, feed);
    sync.apply(activity('x', 1, { boardId: OTHER_BOARD }));
    sync.apply(activity('y', 1, { cardId: CARD }));
    expect(idsOf(queryClient.getQueryData(boardKey))).toEqual(['y']);
    expect(queryClient.getQueryData(cardKey)).toBeUndefined();
  });

  it('re-inserts an event received while the feed GET was running', async () => {
    const answer = deferred<Paginated<ActivityDto>>();
    const fetching = fetchFeed(boardKey, answer.promise);
    expect(queryClient.getQueryState(boardKey)?.fetchStatus).toBe('fetching');

    sync.apply(activity('new', 2));
    // The server read the database before the event: its answer does not have it.
    answer.resolve({ items: [activity('old', 1)], nextCursor: null });
    await fetching;

    expect(idsOf(queryClient.getQueryData(boardKey))).toEqual(['new', 'old']);
  });

  it('does not duplicate a pending event the answer already has', async () => {
    const answer = deferred<Paginated<ActivityDto>>();
    const fetching = fetchFeed(boardKey, answer.promise);
    sync.apply(activity('new', 2));
    answer.resolve({ items: [activity('new', 2), activity('old', 1)], nextCursor: null });
    await fetching;
    expect(idsOf(queryClient.getQueryData(boardKey))).toEqual(['new', 'old']);
  });

  it('applies the event to the previous data and drops it when the GET fails', async () => {
    queryClient.setQueryData(boardKey, feedOf([activity('old', 1)]));
    const answer = deferred<Paginated<ActivityDto>>();
    const fetching = fetchFeed(boardKey, answer.promise).catch(() => undefined);
    sync.apply(activity('new', 2));
    expect(idsOf(queryClient.getQueryData(boardKey))).toEqual(['new', 'old']);

    answer.reject(new Error('offline'));
    await fetching;
    expect(idsOf(queryClient.getQueryData(boardKey))).toEqual(['new', 'old']);

    // Nothing is left pending: a later successful GET is taken as is.
    await fetchFeed(boardKey, Promise.resolve({ items: [activity('old', 1)], nextCursor: null }));
    expect(idsOf(queryClient.getQueryData(boardKey))).toEqual(['old']);
  });

  it('refreshOlderThan invalidates the feeds of this board loaded before the time', () => {
    queryClient.setQueryData(queryKeys.board(BOARD), {
      board: { id: BOARD },
      cards: [{ id: CARD }],
    });
    const otherKey = queryKeys.boardActivities(OTHER_BOARD);
    queryClient.setQueryData(boardKey, feedOf([]));
    queryClient.setQueryData(cardKey, feedOf([]));
    queryClient.setQueryData(otherKey, feedOf([]));

    sync.refreshOlderThan(0);
    expect(queryClient.getQueryState(boardKey)?.isInvalidated).toBe(false);

    sync.refreshOlderThan(Date.now() + 1000);
    expect(queryClient.getQueryState(boardKey)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(cardKey)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(otherKey)?.isInvalidated).toBe(false);
  });
});
