import type { CardDetailDto, ChecklistItemDto } from '@taskflow/shared';
import { describe, expect, it } from 'vitest';
import {
  acceptsChecklistEvent,
  bumpChecklistCounts,
  checklistCounts,
  moveChecklistItem,
  patchChecklistItem,
  reinsertChecklistItem,
  removeChecklistItem,
  replaceChecklistItem,
  upsertChecklistItem,
  withChecklist,
} from './checklist-cache';

const T1 = '2026-06-01T10:00:00.000Z';
const T2 = '2026-06-01T11:00:00.000Z';
const T3 = '2026-06-01T12:00:00.000Z';

function item(id: string, position: string, overrides: Partial<ChecklistItemDto> = {}) {
  return {
    id,
    cardId: 'card',
    title: id,
    done: false,
    position,
    createdAt: T1,
    updatedAt: T2,
    ...overrides,
  } satisfies ChecklistItemDto;
}

const base: CardDetailDto = {
  id: 'card',
  boardId: 'board',
  listId: 'list',
  title: 'Card',
  position: 'a0',
  dueAt: null,
  completedAt: null,
  assigneeIds: [],
  labelIds: [],
  commentCount: 0,
  attachmentCount: 0,
  checklistTotal: 0,
  checklistDone: 0,
  hasDescription: false,
  createdById: null,
  createdAt: T1,
  updatedAt: T1,
  description: null,
  attachments: [],
  checklist: [],
};
const detail = withChecklist(base, [item('b', 'a1', { done: true }), item('a', 'a0')]);
const ids = (card: CardDetailDto) => card.checklist.map((entry) => entry.id);
const nobody = () => false;

describe('items and counters', () => {
  it('sorts by position and counts', () => {
    expect(ids(detail)).toEqual(['a', 'b']);
    expect(detail).toMatchObject({ checklistTotal: 2, checklistDone: 1 });
    expect(checklistCounts([])).toEqual({ checklistTotal: 0, checklistDone: 0 });
  });

  it('never bumps below zero and keeps the object when nothing changes', () => {
    expect(bumpChecklistCounts(base, -1, -1)).toBe(base);
    expect(bumpChecklistCounts(detail, 1, 0).checklistTotal).toBe(3);
  });

  it('patches one item and leaves updatedAt of the card alone', () => {
    const next = patchChecklistItem(detail, 'a', { done: true });
    expect(next.checklistDone).toBe(2);
    expect(next.updatedAt).toBe(detail.updatedAt);
    expect(patchChecklistItem(detail, 'a', { title: 'a' })).toBe(detail);
    expect(patchChecklistItem(detail, 'missing', { done: true })).toBe(detail);
  });

  it('ignores an older server answer and an item that is gone', () => {
    const older = item('a', 'a0', { title: 'old', updatedAt: T1 });
    expect(replaceChecklistItem(detail, older)).toBe(detail);
    expect(replaceChecklistItem(detail, item('gone', 'a5'))).toBe(detail);
    const newer = item('a', 'a0', { title: 'new', updatedAt: T3 });
    expect(replaceChecklistItem(detail, newer).checklist[0]?.title).toBe('new');
  });

  it('upserts without duplicates', () => {
    const next = upsertChecklistItem(detail, item('a', 'a2'));
    expect(ids(next)).toEqual(['b', 'a']);
  });

  it('removes an item and brings it back in place when the delete fails', () => {
    const removed = removeChecklistItem(detail, 'a');
    expect(ids(removed)).toEqual(['b']);
    expect(ids(reinsertChecklistItem(removed, detail, 'a'))).toEqual(['a', 'b']);
    expect(reinsertChecklistItem(detail, detail, 'a')).toBe(detail);
  });

  it('moves to the top, after a sibling, and ignores an unknown sibling', () => {
    expect(ids(moveChecklistItem(detail, 'b', null))).toEqual(['b', 'a']);
    expect(ids(moveChecklistItem(detail, 'a', 'b'))).toEqual(['b', 'a']);
    expect(moveChecklistItem(detail, 'a', 'missing')).toBe(detail);
  });
});

describe('acceptsChecklistEvent', () => {
  const items = detail.checklist;

  it('takes an event written after everything in the cache, even a delete of the newest item', () => {
    expect(acceptsChecklistEvent(items, [], T3, nobody)).toBe(true);
  });

  it('refuses an event older than an item in the cache', () => {
    expect(acceptsChecklistEvent(items, items, T1, nobody)).toBe(false);
  });

  it('refuses while one of the items has a change in flight', () => {
    expect(acceptsChecklistEvent(items, [], T3, (id) => id === 'b')).toBe(false);
    expect(acceptsChecklistEvent([], items, T3, (id) => id === 'b')).toBe(false);
  });
});
