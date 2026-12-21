import type { CardSummaryDto } from '@taskflow/shared';
import { describe, expect, it } from 'vitest';
import {
  ASSIGNEE_ME,
  ASSIGNEE_NONE,
  type BoardFilter,
  boardFilterKey,
  createCardMatcher,
  EMPTY_BOARD_FILTER,
  matchesDue,
  parseBoardFilter,
  sanitizeBoardFilter,
  serializeBoardFilter,
  withBoardFilter,
} from './board-filter';

const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';
const L1 = '33333333-3333-4333-8333-333333333333';
const NOW = Date.parse('2026-06-01T12:00:00.000Z');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const iso = (ms: number) => new Date(ms).toISOString();

function card(overrides: Partial<CardSummaryDto> = {}): CardSummaryDto {
  return {
    id: 'c',
    boardId: 'b',
    listId: 'l',
    title: 'Write Docs',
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
    createdAt: iso(NOW),
    updatedAt: iso(NOW),
    ...overrides,
  };
}

describe('matchesDue boundaries', () => {
  it('overdue: strictly before now and not completed', () => {
    expect(matchesDue(card({ dueAt: iso(NOW - 1) }), 'overdue', NOW)).toBe(true);
    expect(matchesDue(card({ dueAt: iso(NOW) }), 'overdue', NOW)).toBe(false);
    expect(
      matchesDue(card({ dueAt: iso(NOW - HOUR), completedAt: iso(NOW) }), 'overdue', NOW),
    ).toBe(false);
  });

  it('next24h: now inclusive, +24h exclusive', () => {
    expect(matchesDue(card({ dueAt: iso(NOW) }), 'next24h', NOW)).toBe(true);
    expect(matchesDue(card({ dueAt: iso(NOW + DAY - 1) }), 'next24h', NOW)).toBe(true);
    expect(matchesDue(card({ dueAt: iso(NOW + DAY) }), 'next24h', NOW)).toBe(false);
    expect(matchesDue(card({ dueAt: iso(NOW - 1) }), 'next24h', NOW)).toBe(false);
  });

  it('next7d: now inclusive, +7d exclusive', () => {
    expect(matchesDue(card({ dueAt: iso(NOW + 7 * DAY - 1) }), 'next7d', NOW)).toBe(true);
    expect(matchesDue(card({ dueAt: iso(NOW + 7 * DAY) }), 'next7d', NOW)).toBe(false);
  });

  it('none: only cards without a due date', () => {
    expect(matchesDue(card(), 'none', NOW)).toBe(true);
    expect(matchesDue(card({ dueAt: iso(NOW) }), 'none', NOW)).toBe(false);
    expect(matchesDue(card(), 'overdue', NOW)).toBe(false);
  });
});

describe('createCardMatcher', () => {
  const matcher = (filter: Partial<BoardFilter>) =>
    createCardMatcher({ ...EMPTY_BOARD_FILTER, ...filter }, { userId: U1, now: NOW });

  it('matches everything with an empty filter', () => {
    expect(matcher({})(card())).toBe(true);
  });

  it('keyword is case-insensitive on the title', () => {
    expect(matcher({ q: 'docs' })(card())).toBe(true);
    expect(matcher({ q: 'nope' })(card())).toBe(false);
  });

  it('ORs inside a group and ANDs across groups', () => {
    const filter = { labels: [L1], assignees: [U2] };
    expect(matcher(filter)(card({ labelIds: [L1], assigneeIds: [U2] }))).toBe(true);
    expect(matcher(filter)(card({ labelIds: [L1] }))).toBe(false);
    expect(matcher({ assignees: [U1, U2] })(card({ assigneeIds: [U2] }))).toBe(true);
  });

  it('resolves "me" and "none" assignees', () => {
    expect(matcher({ assignees: [ASSIGNEE_ME] })(card({ assigneeIds: [U1] }))).toBe(true);
    expect(matcher({ assignees: [ASSIGNEE_ME] })(card({ assigneeIds: [U2] }))).toBe(false);
    expect(matcher({ assignees: [ASSIGNEE_NONE] })(card())).toBe(true);
    expect(matcher({ assignees: [ASSIGNEE_NONE, U2] })(card({ assigneeIds: [U2] }))).toBe(true);
    expect(matcher({ assignees: [ASSIGNEE_NONE] })(card({ assigneeIds: [U2] }))).toBe(false);
  });

  it('filters by completion', () => {
    const done = card({ completedAt: iso(NOW) });
    expect(matcher({ completed: true })(done)).toBe(true);
    expect(matcher({ completed: true })(card())).toBe(false);
    expect(matcher({ completed: false })(card())).toBe(true);
  });
});

describe('parse / serialize', () => {
  it('round-trips a full filter', () => {
    const filter: BoardFilter = {
      q: 'docs',
      labels: [L1],
      assignees: [ASSIGNEE_ME, ASSIGNEE_NONE, U2],
      due: ['overdue', 'next7d'],
      completed: false,
    };
    expect(parseBoardFilter(serializeBoardFilter(filter))).toEqual(filter);
  });

  it('serializes the empty filter as all-null', () => {
    expect(serializeBoardFilter(EMPTY_BOARD_FILTER)).toEqual({
      q: null,
      labels: null,
      assignees: null,
      due: null,
      completed: null,
    });
  });

  it('ignores malformed values and de-duplicates', () => {
    const parsed = parseBoardFilter({
      q: '  hi  ',
      labels: `${L1},not-a-uuid,${L1}`,
      assignees: 'me,,bogus',
      due: 'overdue,whenever',
      completed: 'maybe',
    });
    expect(parsed).toEqual({
      q: 'hi',
      labels: [L1],
      assignees: ['me'],
      due: ['overdue'],
      completed: null,
    });
  });

  it('withBoardFilter keeps unrelated params and removes cleared ones', () => {
    const params = new URLSearchParams('keep=1&q=old&due=overdue');
    const next = withBoardFilter(params, { ...EMPTY_BOARD_FILTER, q: 'new' });
    expect(next.get('keep')).toBe('1');
    expect(next.get('q')).toBe('new');
    expect(next.has('due')).toBe(false);
  });
});

describe('sanitizeBoardFilter', () => {
  it('drops unknown ids and returns the same object when nothing changed', () => {
    const filter = { ...EMPTY_BOARD_FILTER, labels: [L1], assignees: [ASSIGNEE_ME, U2] };
    expect(sanitizeBoardFilter(filter, new Set([L1]), new Set([U2]))).toBe(filter);
    expect(sanitizeBoardFilter(filter, new Set<string>(), new Set<string>())).toEqual({
      ...filter,
      labels: [],
      assignees: [ASSIGNEE_ME],
    });
  });
});

describe('boardFilterKey', () => {
  const filter: BoardFilter = {
    q: 'docs',
    labels: [L1],
    assignees: [ASSIGNEE_ME],
    due: ['overdue'],
    completed: false,
  };

  it('is the same for equal filters, whatever their identity', () => {
    const copy: BoardFilter = {
      ...filter,
      labels: [...filter.labels],
      assignees: [...filter.assignees],
      due: [...filter.due],
    };
    expect(boardFilterKey(copy)).toBe(boardFilterKey(filter));
    expect(boardFilterKey(parseBoardFilter(serializeBoardFilter(filter)))).toBe(
      boardFilterKey(filter),
    );
  });

  it('changes when any group changes', () => {
    const key = boardFilterKey(filter);
    expect(boardFilterKey({ ...filter, q: 'doc' })).not.toBe(key);
    expect(boardFilterKey({ ...filter, labels: [] })).not.toBe(key);
    expect(boardFilterKey({ ...filter, assignees: [ASSIGNEE_NONE] })).not.toBe(key);
    expect(boardFilterKey({ ...filter, due: ['next7d'] })).not.toBe(key);
    expect(boardFilterKey({ ...filter, completed: null })).not.toBe(key);
  });

  it('does not mix values across groups', () => {
    expect(boardFilterKey({ ...EMPTY_BOARD_FILTER, q: 'me' })).not.toBe(
      boardFilterKey({ ...EMPTY_BOARD_FILTER, assignees: [ASSIGNEE_ME] }),
    );
  });
});
