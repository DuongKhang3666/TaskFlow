import type { ActivityDto, Paginated } from '@taskflow/shared';
import { describe, expect, it } from 'vitest';
import {
  type ActivityFeed,
  compareActivities,
  feedActivities,
  hasActivity,
  insertActivities,
  insertActivity,
} from './activities-cache';

const BOARD = '00000000-0000-4000-8000-0000000000b0';
const T0 = Date.parse('2026-06-01T12:00:00.000Z');

/** Activity `n` seconds after T0 (bigger = newer); ids sort like their suffix. */
function activity(id: string, seconds: number): ActivityDto {
  return {
    id,
    type: 'CARD_COMPLETED',
    actor: null,
    boardId: BOARD,
    cardId: null,
    data: { cardTitle: id },
    createdAt: new Date(T0 + seconds * 1000).toISOString(),
  };
}

function page(items: ActivityDto[], nextCursor: string | null): Paginated<ActivityDto> {
  return { items, nextCursor };
}

function feed(...pages: Paginated<ActivityDto>[]): ActivityFeed {
  return { pages, pageParams: pages.map((_, index) => (index === 0 ? null : `cursor-${index}`)) };
}

const ids = (value: ActivityFeed) => value.pages.map((p) => p.items.map((item) => item.id));

describe('compareActivities', () => {
  it('sorts newest first', () => {
    const items = [activity('a', 1), activity('b', 3), activity('c', 2)];
    expect(items.sort(compareActivities).map((item) => item.id)).toEqual(['b', 'c', 'a']);
  });

  it('breaks createdAt ties by id, descending (the API order)', () => {
    const items = [activity('id-1', 5), activity('id-3', 5), activity('id-2', 5)];
    expect(items.sort(compareActivities).map((item) => item.id)).toEqual(['id-3', 'id-2', 'id-1']);
    expect(compareActivities(activity('x', 5), activity('x', 5))).toBe(0);
  });
});

describe('feedActivities / hasActivity', () => {
  it('flattens the pages in order and drops duplicates', () => {
    const value = feed(
      page([activity('e', 5), activity('d', 4)], 'd'),
      page([activity('d', 4), activity('c', 3)], null),
    );
    expect(feedActivities(value).map((item) => item.id)).toEqual(['e', 'd', 'c']);
    expect(hasActivity(value, 'c')).toBe(true);
    expect(hasActivity(value, 'z')).toBe(false);
  });
});

describe('insertActivity', () => {
  it('puts a new activity at the top of the first page', () => {
    const value = feed(page([activity('b', 2), activity('a', 1)], null));
    const next = insertActivity(value, activity('c', 3));
    expect(ids(next)).toEqual([['c', 'b', 'a']]);
    expect(next.pageParams).toBe(value.pageParams);
  });

  it('returns the same object for an activity already in the feed', () => {
    const value = feed(page([activity('b', 2)], 'b'), page([activity('a', 1)], null));
    expect(insertActivity(value, activity('a', 1))).toBe(value);
    expect(insertActivity(value, activity('b', 2))).toBe(value);
  });

  it('places a same-time activity by id', () => {
    const value = feed(page([activity('id-3', 5), activity('id-1', 5)], null));
    expect(ids(insertActivity(value, activity('id-2', 5)))).toEqual([['id-3', 'id-2', 'id-1']]);
  });

  it('inserts into the page it belongs to and keeps the other pages', () => {
    const value = feed(
      page([activity('f', 6), activity('e', 5)], 'e'),
      page([activity('c', 3), activity('a', 1)], null),
    );
    const next = insertActivity(value, activity('b', 2));
    expect(ids(next)).toEqual([
      ['f', 'e'],
      ['c', 'b', 'a'],
    ]);
    expect(next.pages[0]).toBe(value.pages[0]);
    // The cursor still points at the last item the server returned on that page.
    expect(next.pages[1]?.nextCursor).toBeNull();
  });

  it('leaves out an activity older than every loaded one while more pages exist', () => {
    const value = feed(page([activity('c', 3), activity('b', 2)], 'b'));
    expect(insertActivity(value, activity('a', 1))).toBe(value);
  });

  it('appends an activity older than everything when the last page is the end', () => {
    const value = feed(page([activity('c', 3)], 'c'), page([activity('b', 2)], null));
    expect(ids(insertActivity(value, activity('a', 1)))).toEqual([['c'], ['b', 'a']]);
  });

  it('fills an empty feed', () => {
    expect(ids(insertActivity(feed(page([], null)), activity('a', 1)))).toEqual([['a']]);
  });
});

describe('insertActivities', () => {
  it('inserts several activities in order and skips the known ones', () => {
    const value = feed(page([activity('b', 2)], null));
    const next = insertActivities(value, [activity('d', 4), activity('b', 2), activity('c', 3)]);
    expect(ids(next)).toEqual([['d', 'c', 'b']]);
  });

  it('returns the same object when nothing is new', () => {
    const value = feed(page([activity('b', 2)], null));
    expect(insertActivities(value, [activity('b', 2)])).toBe(value);
    expect(insertActivities(value, [])).toBe(value);
  });
});
