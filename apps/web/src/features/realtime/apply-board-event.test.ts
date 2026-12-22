import type {
  BoardDetailDto,
  CardDetailDto,
  CardSummaryDto,
  ChecklistItemDto,
  CommentDto,
  LabelDto,
  ListDto,
  ServerToClientPayloads,
} from '@taskflow/shared';
import { describe, expect, it } from 'vitest';
import {
  type ApplyContext,
  applyBoardEvent,
  applyCardDetailEvent,
  type BoardRoomEvent,
  type BoardRoomEventName,
  cardIdOfEvent,
} from './apply-board-event';

const BOARD = '00000000-0000-4000-8000-0000000000b1';
const WS = '00000000-0000-4000-8000-0000000000a1';
const L1 = '00000000-0000-4000-8000-000000000011';
const L2 = '00000000-0000-4000-8000-000000000012';
const C1 = '00000000-0000-4000-8000-0000000000c1';
const C2 = '00000000-0000-4000-8000-0000000000c2';
const LB1 = '00000000-0000-4000-8000-0000000000d1';
const U1 = '00000000-0000-4000-8000-0000000000e1';
const U2 = '00000000-0000-4000-8000-0000000000e2';

const OLD = '2026-06-01T10:00:00.000Z';
const NOW = '2026-06-01T12:00:00.000Z';
const NEW = '2026-06-01T13:00:00.000Z';

function list(id: string, overrides: Partial<ListDto> = {}): ListDto {
  return {
    id,
    boardId: BOARD,
    title: `List ${id.slice(-2)}`,
    color: 'BLUE',
    position: 'a0',
    createdAt: OLD,
    updatedAt: NOW,
    ...overrides,
  };
}

function card(id: string, overrides: Partial<CardSummaryDto> = {}): CardSummaryDto {
  return {
    id,
    boardId: BOARD,
    listId: L1,
    title: `Card ${id.slice(-2)}`,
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
    createdById: U1,
    createdAt: OLD,
    updatedAt: NOW,
    ...overrides,
  };
}

const label: LabelDto = { id: LB1, boardId: BOARD, name: 'Bug', color: 'RED' };

function board(): BoardDetailDto {
  return {
    board: {
      id: BOARD,
      workspaceId: WS,
      title: 'Board',
      color: 'BLUE',
      createdById: U1,
      createdAt: OLD,
      updatedAt: NOW,
    },
    myRole: 'OWNER',
    lists: [list(L1), list(L2, { position: 'a1' })],
    cards: [card(C1, { labelIds: [LB1], commentCount: 1 }), card(C2, { listId: L2 })],
    labels: [label],
    members: [{ userId: U1, name: 'An', avatarUrl: null, role: 'OWNER' }],
  };
}

function comment(cardId: string): CommentDto {
  return {
    id: '00000000-0000-4000-8000-0000000000f1',
    cardId,
    author: { id: U1, name: 'An', avatarUrl: null },
    body: 'hi',
    mentions: [],
    createdAt: NEW,
    updatedAt: NEW,
  };
}

function event<K extends BoardRoomEventName>(
  name: K,
  data: ServerToClientPayloads[K],
): BoardRoomEvent {
  return {
    name,
    envelope: {
      eventId: `event-${name}`,
      actorId: U1,
      clientMutationId: null,
      boardId: BOARD,
      occurredAt: NEW,
      data,
    },
  } as BoardRoomEvent; // `K` is a single name here; TS cannot narrow the mapped union by it.
}

function context(inFlight: string[] = [], deleted: string[] = []): ApplyContext {
  return {
    isInFlight: (id) => inFlight.includes(id),
    isDeleted: (id) => deleted.includes(id),
    isChecklistStateNewer: () => false,
  };
}

const ctx = context();

describe('board:updated', () => {
  it('replaces the board when the event is not older', () => {
    const before = board();
    const out = applyBoardEvent(
      before,
      event('board:updated', { board: { ...before.board, title: 'Renamed', updatedAt: NEW } }),
      ctx,
    );
    expect(out.board.board.title).toBe('Renamed');
    expect(out.board.lists).toBe(before.lists);
    expect(out.resync).toBe(false);
  });

  it('keeps the same object for an older event or another board', () => {
    const before = board();
    const older = { ...before.board, title: 'Old', updatedAt: OLD };
    expect(applyBoardEvent(before, event('board:updated', { board: older }), ctx).board).toBe(
      before,
    );
    const other = { ...before.board, id: WS, updatedAt: NEW };
    expect(applyBoardEvent(before, event('board:updated', { board: other }), ctx).board).toBe(
      before,
    );
  });

  it('resyncs while this tab edits the board', () => {
    const before = board();
    const out = applyBoardEvent(
      before,
      event('board:updated', { board: { ...before.board, updatedAt: NEW } }),
      context([BOARD]),
    );
    expect(out).toEqual({ board: before, resync: true, deletedIds: [] });
  });
});

describe('list events', () => {
  it('list:created appends an unknown list', () => {
    const L3 = '00000000-0000-4000-8000-000000000013';
    const out = applyBoardEvent(board(), event('list:created', { list: list(L3) }), ctx);
    expect(out.board.lists.map((item) => item.id)).toEqual([L1, L2, L3]);
  });

  it('list:created of a tombstoned list is dropped', () => {
    const before = board();
    const L3 = '00000000-0000-4000-8000-000000000013';
    const out = applyBoardEvent(
      before,
      event('list:created', { list: list(L3) }),
      context([], [L3]),
    );
    expect(out.board).toBe(before);
  });

  it('list:updated replaces a known list and keeps the others', () => {
    const before = board();
    const out = applyBoardEvent(
      before,
      event('list:updated', { list: list(L1, { title: 'Doing', updatedAt: NEW }) }),
      ctx,
    );
    expect(out.board.lists[0]?.title).toBe('Doing');
    expect(out.board.lists[1]).toBe(before.lists[1]);
    expect(out.board.cards).toBe(before.cards);
  });

  it('list:moved older than the cache changes nothing', () => {
    const before = board();
    const out = applyBoardEvent(
      before,
      event('list:moved', { list: list(L1, { position: 'z', updatedAt: OLD }) }),
      ctx,
    );
    expect(out.board).toBe(before);
    expect(out.resync).toBe(false);
  });

  it('list:updated of an unknown or in-flight list asks for a resync', () => {
    const L3 = '00000000-0000-4000-8000-000000000013';
    expect(applyBoardEvent(board(), event('list:updated', { list: list(L3) }), ctx).resync).toBe(
      true,
    );
    expect(
      applyBoardEvent(board(), event('list:updated', { list: list(L1) }), context([L1])).resync,
    ).toBe(true);
  });

  it('list:deleted removes the list with its cards and tombstones them', () => {
    const out = applyBoardEvent(board(), event('list:deleted', { listId: L1 }), ctx);
    expect(out.board.lists.map((item) => item.id)).toEqual([L2]);
    expect(out.board.cards.map((item) => item.id)).toEqual([C2]);
    expect(out.deletedIds).toEqual([L1, C1]);
  });
});

describe('card events', () => {
  const C3 = '00000000-0000-4000-8000-0000000000c3';

  it('card:created inserts the card without touching the others', () => {
    const before = board();
    const out = applyBoardEvent(before, event('card:created', { card: card(C3) }), ctx);
    expect(out.board.cards.map((item) => item.id)).toEqual([C1, C2, C3]);
    expect(out.board.cards[0]).toBe(before.cards[0]);
    expect(out.resync).toBe(false);
  });

  it('card:created in an unknown list resyncs, in a deleted list is dropped', () => {
    const L9 = '00000000-0000-4000-8000-000000000019';
    const before = board();
    const created = event('card:created', { card: card(C3, { listId: L9 }) });
    expect(applyBoardEvent(before, created, ctx)).toEqual({
      board: before,
      resync: true,
      deletedIds: [],
    });
    expect(applyBoardEvent(before, created, context([], [L9])).resync).toBe(false);
    expect(applyBoardEvent(before, created, context([], [L9])).board).toBe(before);
  });

  it('a card naming an unknown member is applied and asks for a resync', () => {
    const out = applyBoardEvent(
      board(),
      event('card:created', { card: card(C3, { assigneeIds: [U2] }) }),
      ctx,
    );
    expect(out.board.cards.some((item) => item.id === C3)).toBe(true);
    expect(out.resync).toBe(true);
  });

  it('card:updated replaces when newer, ignores when older', () => {
    const before = board();
    const newer = applyBoardEvent(
      before,
      event('card:updated', { card: card(C1, { title: 'New', updatedAt: NEW }) }),
      ctx,
    );
    expect(newer.board.cards[0]?.title).toBe('New');
    expect(newer.board.cards[1]).toBe(before.cards[1]);

    const older = applyBoardEvent(
      before,
      event('card:updated', { card: card(C1, { title: 'Old', updatedAt: OLD }) }),
      ctx,
    );
    expect(older.board).toBe(before);
  });

  it('card:updated of an unknown or in-flight card resyncs; of a deleted one is dropped', () => {
    const C9 = '00000000-0000-4000-8000-0000000000c9';
    const before = board();
    expect(applyBoardEvent(before, event('card:updated', { card: card(C9) }), ctx).resync).toBe(
      true,
    );
    expect(
      applyBoardEvent(before, event('card:updated', { card: card(C1) }), context([C1])).resync,
    ).toBe(true);
    const dropped = applyBoardEvent(
      before,
      event('card:updated', { card: card(C9) }),
      context([], [C9]),
    );
    expect(dropped).toEqual({ board: before, resync: false, deletedIds: [] });
  });

  it('card:moved to another list moves it', () => {
    const out = applyBoardEvent(
      board(),
      event('card:moved', {
        card: card(C1, { listId: L2, position: 'b0', updatedAt: NEW }),
        fromListId: L1,
      }),
      ctx,
    );
    expect(out.board.cards.find((item) => item.id === C1)?.listId).toBe(L2);
  });

  it('card:moved into a deleted list removes the card', () => {
    const L9 = '00000000-0000-4000-8000-000000000019';
    const out = applyBoardEvent(
      board(),
      event('card:moved', { card: card(C1, { listId: L9, updatedAt: NEW }), fromListId: L1 }),
      context([], [L9]),
    );
    expect(out.board.cards.map((item) => item.id)).toEqual([C2]);
  });

  it('card:deleted removes and tombstones the card', () => {
    const out = applyBoardEvent(board(), event('card:deleted', { cardId: C1, listId: L1 }), ctx);
    expect(out.board.cards.map((item) => item.id)).toEqual([C2]);
    expect(out.deletedIds).toEqual([C1]);
  });
});

describe('label events', () => {
  it('label:updated changes the label', () => {
    const out = applyBoardEvent(
      board(),
      event('label:updated', { label: { ...label, name: 'Defect' } }),
      ctx,
    );
    expect(out.board.labels[0]?.name).toBe('Defect');
  });

  it('label:deleted strips the label from every card', () => {
    const before = board();
    const out = applyBoardEvent(before, event('label:deleted', { labelId: LB1 }), ctx);
    expect(out.board.labels).toEqual([]);
    expect(out.board.cards[0]?.labelIds).toEqual([]);
    expect(out.board.cards[1]).toBe(before.cards[1]);
    expect(out.deletedIds).toEqual([LB1]);
  });
});

describe('counters', () => {
  it('comment:created / comment:deleted change commentCount, never below 0', () => {
    const created = applyBoardEvent(
      board(),
      event('comment:created', { comment: comment(C1) }),
      ctx,
    );
    expect(created.board.cards[0]?.commentCount).toBe(2);

    const before = board();
    const deleted = applyBoardEvent(
      before,
      event('comment:deleted', { commentId: 'x', cardId: C2 }),
      ctx,
    );
    expect(deleted.board).toBe(before);
  });

  it('a counter of an unknown card resyncs, of a deleted card is dropped', () => {
    const C9 = '00000000-0000-4000-8000-0000000000c9';
    const counted = event('comment:created', { comment: comment(C9) });
    expect(applyBoardEvent(board(), counted, ctx).resync).toBe(true);
    expect(applyBoardEvent(board(), counted, context([], [C9])).resync).toBe(false);
  });

  it('comment:updated leaves the board alone', () => {
    const before = board();
    expect(
      applyBoardEvent(before, event('comment:updated', { comment: comment(C1) }), ctx).board,
    ).toBe(before);
  });
});

describe('cardIdOfEvent', () => {
  it('finds the card of card, comment and attachment events', () => {
    expect(cardIdOfEvent(event('card:updated', { card: card(C1) }))).toBe(C1);
    expect(cardIdOfEvent(event('card:deleted', { cardId: C2, listId: L1 }))).toBe(C2);
    expect(cardIdOfEvent(event('comment:created', { comment: comment(C1) }))).toBe(C1);
    expect(cardIdOfEvent(event('list:deleted', { listId: L1 }))).toBeNull();
  });
});

describe('applyCardDetailEvent', () => {
  function detail(overrides: Partial<CardDetailDto> = {}): CardDetailDto {
    return {
      ...card(C1, { hasDescription: true }),
      description: 'Text',
      attachments: [],
      checklist: [],
      ...overrides,
    };
  }

  it('ignores events of another card', () => {
    const before = detail();
    const out = applyCardDetailEvent(
      before,
      event('card:deleted', { cardId: C2, listId: L1 }),
      ctx,
    );
    expect(out.detail).toBe(before);
  });

  it('takes the description sent with card:updated', () => {
    const out = applyCardDetailEvent(
      detail(),
      event('card:updated', { card: card(C1, { updatedAt: NEW }), description: 'New text' }),
      ctx,
    );
    expect(out).toMatchObject({ detail: { description: 'New text' }, refetch: false });
  });

  it('clears the description when the card has none any more', () => {
    const out = applyCardDetailEvent(
      detail(),
      event('card:updated', { card: card(C1, { hasDescription: false, updatedAt: NEW }) }),
      ctx,
    );
    expect(out.detail?.description).toBeNull();
  });

  it('keeps a cached description and refetches one it does not hold', () => {
    const changed = event('card:moved', {
      card: card(C1, { hasDescription: true, listId: L2, updatedAt: NEW }),
      fromListId: L1,
    });
    const kept = applyCardDetailEvent(detail(), changed, ctx);
    expect(kept).toMatchObject({ detail: { description: 'Text', listId: L2 }, refetch: false });
    const missing = applyCardDetailEvent(detail({ description: null }), changed, ctx);
    expect(missing.refetch).toBe(true);
  });

  it('ignores an older card version and refetches while this tab edits the card', () => {
    const before = detail();
    const older = event('card:updated', { card: card(C1, { title: 'Old', updatedAt: OLD }) });
    expect(applyCardDetailEvent(before, older, ctx).detail).toBe(before);
    expect(applyCardDetailEvent(before, older, context([C1]))).toEqual({
      detail: before,
      refetch: true,
    });
  });

  it('card:deleted drops the detail; comments count; attachments refetch', () => {
    expect(
      applyCardDetailEvent(detail(), event('card:deleted', { cardId: C1, listId: L1 }), ctx).detail,
    ).toBeNull();
    expect(
      applyCardDetailEvent(detail(), event('comment:created', { comment: comment(C1) }), ctx).detail
        ?.commentCount,
    ).toBe(1);
    expect(
      applyCardDetailEvent(
        detail(),
        event('attachment:deleted', { attachmentId: 'x', cardId: C1 }),
        ctx,
      ).refetch,
    ).toBe(true);
  });
});

describe('checklist:changed', () => {
  const item = (id: string, overrides: Partial<ChecklistItemDto> = {}): ChecklistItemDto => ({
    id,
    cardId: C1,
    title: id,
    done: false,
    position: 'a0',
    createdAt: OLD,
    updatedAt: NOW,
    ...overrides,
  });
  const items = [item('i2', { position: 'a1' }), item('i1', { done: true })];
  const changed = event('checklist:changed', { cardId: C1, items });
  const detailOf = (checklist: ChecklistItemDto[], overrides: Partial<CardDetailDto> = {}) => ({
    ...card(C1),
    description: null,
    attachments: [],
    checklist,
    ...overrides,
  });

  it('is about its card', () => {
    expect(cardIdOfEvent(changed)).toBe(C1);
  });

  it('sets the counters of the card face without looking at the card updatedAt', () => {
    const before = board();
    // The card is newer than the event; a checklist change does not move `updatedAt`.
    const cards = before.cards.map((c) => ({ ...c, updatedAt: '2026-06-02T00:00:00.000Z' }));
    const out = applyBoardEvent({ ...before, cards }, changed, ctx);
    expect(out.board.cards[0]).toMatchObject({ checklistTotal: 2, checklistDone: 1 });
    expect(out.board.cards[1]).toBe(cards[1]);
    expect(out.resync).toBe(false);
  });

  it('is idempotent on the board', () => {
    const once = applyBoardEvent(board(), changed, ctx).board;
    expect(applyBoardEvent(once, changed, ctx).board.cards[0]).toBe(once.cards[0]);
  });

  it('drops a deleted card, resyncs for an unknown card or an item in flight', () => {
    const before = board();
    expect(applyBoardEvent(before, changed, context([], [C1]))).toMatchObject({
      board: before,
      resync: false,
    });
    const unknown = event('checklist:changed', { cardId: 'unknown', items });
    expect(applyBoardEvent(before, unknown, ctx).resync).toBe(true);
    const inFlight = applyBoardEvent(before, changed, context(['i1']));
    expect(inFlight.board).toBe(before);
    expect(inFlight.resync).toBe(true);
  });

  it('never applies an event older than the known state, or one with a deleted item', () => {
    const before = board();
    const late: ApplyContext = { ...ctx, isChecklistStateNewer: () => true };
    const detail = detailOf([item('i1')]);
    for (const context_ of [late, context([], ['i2'])]) {
      const out = applyBoardEvent(before, changed, context_);
      expect(out.board).toBe(before);
      expect(out.resync).toBe(true);
      expect(applyCardDetailEvent(detail, changed, context_)).toEqual({ detail, refetch: true });
    }
  });

  it('replaces the items of the open card, sorted, whatever the card updatedAt is', () => {
    const detail = detailOf([item('gone')], { updatedAt: '2026-06-02T00:00:00.000Z' });
    const out = applyCardDetailEvent(detail, changed, ctx);
    expect(out.refetch).toBe(false);
    expect(out.detail?.checklist.map((i) => i.id)).toEqual(['i1', 'i2']);
    expect(out.detail).toMatchObject({ checklistTotal: 2, checklistDone: 1 });
  });

  it('refetches the open card instead of undoing something newer or in flight', () => {
    const newer = detailOf([item('i1', { updatedAt: '2026-06-01T14:00:00.000Z' })]);
    expect(applyCardDetailEvent(newer, changed, ctx)).toEqual({ detail: newer, refetch: true });
    const detail = detailOf([item('i1')]);
    expect(applyCardDetailEvent(detail, changed, context(['i1']))).toEqual({
      detail,
      refetch: true,
    });
  });

  it('keeps the checklist when a card:updated carries other counters', () => {
    const detail = detailOf(items, { checklistTotal: 2, checklistDone: 1 });
    const out = applyCardDetailEvent(
      detail,
      event('card:updated', { card: card(C1, { title: 'New', updatedAt: NEW }) }),
      ctx,
    );
    expect(out.detail).toMatchObject({ title: 'New', checklistTotal: 2, checklistDone: 1 });
  });
});
