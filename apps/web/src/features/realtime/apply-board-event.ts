import type {
  BoardDetailDto,
  CardDetailDto,
  CardSummaryDto,
  ServerToClientEventName,
  ServerToClientPayloads,
  SocketEnvelope,
} from '@taskflow/shared';
import {
  findCard,
  findList,
  mapCard,
  removeCard,
  removeLabel,
  removeList,
  replaceBoard,
  replaceCard,
  replaceList,
  upsertCard,
  upsertLabel,
  upsertList,
} from '../boards/board-cache';
import {
  acceptsChecklistEvent,
  type ChecklistEventContext,
  checklistCounts,
  withChecklist,
  withChecklistCounts,
} from '../cards/checklist-cache';

/**
 * Pure, React-free reducer of the board room events (spec 9.4) over the `['board', boardId]`
 * cache (`BoardDetailDto`) and the `['card', cardId]` cache (`CardDetailDto`). Spec 5.6 rules 3
 * and 4 live here; rules 1 (own `clientMutationId`) and 2 (seen `eventId`) are applied by the
 * caller before calling it.
 *
 * - Replace-only with the `updatedAt` guard of WP 1.6 (`replace*`): an older event never wins.
 * - A deleted entity is never resurrected: events for a tombstoned id are dropped.
 * - An entity with an optimistic mutation of this tab in flight is left alone and the board is
 *   refetched once the mutations settled (`resync`): the server state wins, without flicker.
 * - An entity the cache does not know (rule 4) also asks for a `resync`; so does a card that
 *   references an assignee or a label the board does not know yet (e.g. a member who joined
 *   after the board was loaded: `members` only comes with the board GET).
 * - Untouched lists/cards keep their identity (memoised components do not re-render).
 */

export const BOARD_ROOM_EVENTS = [
  'board:updated',
  'board:deleted',
  'list:created',
  'list:updated',
  'list:moved',
  'list:deleted',
  'card:created',
  'card:updated',
  'card:moved',
  'card:deleted',
  'label:created',
  'label:updated',
  'label:deleted',
  'comment:created',
  'comment:updated',
  'comment:deleted',
  'attachment:created',
  'attachment:deleted',
  'checklist:changed',
  'activity:created',
] as const satisfies readonly ServerToClientEventName[];

export type BoardRoomEventName = (typeof BOARD_ROOM_EVENTS)[number];

/** A board room event with its name, so `switch (event.name)` narrows `envelope.data`. */
export type BoardRoomEvent = {
  [K in BoardRoomEventName]: { name: K; envelope: SocketEnvelope<ServerToClientPayloads[K]> };
}[BoardRoomEventName];

export interface ApplyContext extends ChecklistEventContext {
  /** This tab has an optimistic mutation of this entity in flight. */
  isInFlight: (id: string) => boolean;
  /** The server reported this entity as deleted (tombstone). */
  isDeleted: (id: string) => boolean;
}

export interface BoardEventOutcome {
  /** The new cache value; the SAME object when nothing changed. */
  board: BoardDetailDto;
  /** Refetch the board once this tab's board mutations settled (rule 4 / in-flight conflict). */
  resync: boolean;
  /** Ids to tombstone (deleted list + its cards, deleted card, deleted label). */
  deletedIds: readonly string[];
}

const NONE: readonly string[] = [];

function keep(board: BoardDetailDto): BoardEventOutcome {
  return { board, resync: false, deletedIds: NONE };
}

function resync(board: BoardDetailDto): BoardEventOutcome {
  return { board, resync: true, deletedIds: NONE };
}

function changed(board: BoardDetailDto, deletedIds: readonly string[] = NONE): BoardEventOutcome {
  return { board, resync: false, deletedIds };
}

/** `card:updated` / `card:moved` share the same logic: replace an existing card. */
function applyCardChange(
  board: BoardDetailDto,
  card: CardSummaryDto,
  ctx: ApplyContext,
): BoardEventOutcome {
  if (ctx.isDeleted(card.id)) {
    return keep(board);
  }
  if (!findCard(board, card.id) || ctx.isInFlight(card.id)) {
    return resync(board);
  }
  if (!findList(board, card.listId)) {
    // Moved into a list we do not have: deleted (drop the card with it) or not loaded yet.
    return ctx.isDeleted(card.listId) ? changed(removeCard(board, card.id)) : resync(board);
  }
  return withReferences(replaceCard(board, card), card, ctx);
}

/**
 * Applied card that references an assignee / label missing from the board: refetch the board
 * (members and labels only come with the board GET). A tombstoned label is not a reason.
 */
function hasUnknownReferences(
  board: BoardDetailDto,
  card: CardSummaryDto,
  ctx: ApplyContext,
): boolean {
  return (
    card.assigneeIds.some((id) => !board.members.some((member) => member.userId === id)) ||
    card.labelIds.some((id) => !ctx.isDeleted(id) && !board.labels.some((label) => label.id === id))
  );
}

function withReferences(
  next: BoardDetailDto,
  card: CardSummaryDto,
  ctx: ApplyContext,
): BoardEventOutcome {
  return { board: next, resync: hasUnknownReferences(next, card, ctx), deletedIds: NONE };
}

type CounterField = 'commentCount' | 'attachmentCount';

/**
 * Counter change (`comment:*`, `attachment:*`): not a new card version, `updatedAt` untouched.
 * Known limit: a delta is NOT idempotent. If a board GET that already counted the comment lands
 * before its event, the count is off by one until the next refetch. Mitigated by the "refetch
 * again after a GET that overlapped an event" rule in board-sync.ts and by our own comment
 * mutations holding board refetches back until they settled. The exact fix needs the absolute
 * count in the event payload (contract proposal of WP 2.3: `commentCount` / `attachmentCount`).
 */
function bumpCounter(
  board: BoardDetailDto,
  cardId: string,
  field: CounterField,
  delta: 1 | -1,
  ctx: ApplyContext,
): BoardEventOutcome {
  const card = findCard(board, cardId);
  if (!card) {
    return ctx.isDeleted(cardId) ? keep(board) : resync(board);
  }
  const value = Math.max(0, card[field] + delta);
  return value === card[field]
    ? keep(board)
    : changed(upsertCard(board, { ...card, [field]: value }));
}

export function applyBoardEvent(
  board: BoardDetailDto,
  event: BoardRoomEvent,
  ctx: ApplyContext,
): BoardEventOutcome {
  switch (event.name) {
    case 'board:updated': {
      const dto = event.envelope.data.board;
      if (dto.id !== board.board.id) {
        return keep(board);
      }
      return ctx.isInFlight(dto.id) ? resync(board) : changed(replaceBoard(board, dto));
    }
    case 'board:deleted':
      // Navigation + cache removal are UI side effects (useBoardRealtime).
      return keep(board);

    case 'list:created': {
      const { list } = event.envelope.data;
      if (ctx.isDeleted(list.id)) {
        return keep(board);
      }
      if (!findList(board, list.id)) {
        return changed(upsertList(board, list));
      }
      return ctx.isInFlight(list.id) ? resync(board) : changed(replaceList(board, list));
    }
    case 'list:updated':
    case 'list:moved': {
      const { list } = event.envelope.data;
      if (ctx.isDeleted(list.id)) {
        return keep(board);
      }
      if (!findList(board, list.id) || ctx.isInFlight(list.id)) {
        return resync(board);
      }
      return changed(replaceList(board, list));
    }
    case 'list:deleted': {
      const { listId } = event.envelope.data;
      const deletedIds = [
        listId,
        ...board.cards.filter((card) => card.listId === listId).map((card) => card.id),
      ];
      return changed(removeList(board, listId), deletedIds);
    }

    case 'card:created': {
      const { card } = event.envelope.data;
      if (ctx.isDeleted(card.id) || ctx.isDeleted(card.listId)) {
        return keep(board);
      }
      if (!findList(board, card.listId)) {
        return resync(board);
      }
      if (!findCard(board, card.id)) {
        return withReferences(upsertCard(board, card), card, ctx);
      }
      return ctx.isInFlight(card.id)
        ? resync(board)
        : withReferences(replaceCard(board, card), card, ctx);
    }
    case 'card:updated':
    case 'card:moved':
      return applyCardChange(board, event.envelope.data.card, ctx);
    case 'card:deleted': {
      const { cardId } = event.envelope.data;
      return changed(removeCard(board, cardId), [cardId]);
    }

    case 'label:created':
    case 'label:updated': {
      const { label } = event.envelope.data;
      if (ctx.isDeleted(label.id)) {
        return keep(board);
      }
      // `LabelDto` has no `updatedAt`: while our own edit of it is in flight, let the server decide.
      return ctx.isInFlight(label.id) ? resync(board) : changed(upsertLabel(board, label));
    }
    case 'label:deleted': {
      const { labelId } = event.envelope.data;
      return changed(removeLabel(board, labelId), [labelId]);
    }

    case 'comment:created':
      return bumpCounter(board, event.envelope.data.comment.cardId, 'commentCount', 1, ctx);
    case 'comment:deleted':
      return bumpCounter(board, event.envelope.data.cardId, 'commentCount', -1, ctx);
    case 'attachment:created':
      return bumpCounter(board, event.envelope.data.attachment.cardId, 'attachmentCount', 1, ctx);
    case 'attachment:deleted':
      return bumpCounter(board, event.envelope.data.cardId, 'attachmentCount', -1, ctx);

    case 'checklist:changed': {
      // The counters are absolute (whole checklist in the payload), hence idempotent.
      const { data, occurredAt } = event.envelope;
      const { cardId, items } = data;
      if (ctx.isDeleted(cardId)) {
        return keep(board);
      }
      if (!findCard(board, cardId) || !acceptsChecklistEvent(data, occurredAt, ctx)) {
        return resync(board);
      }
      return changed(
        mapCard(board, cardId, (card) => withChecklistCounts(card, checklistCounts(items))),
      );
    }

    case 'comment:updated':
    case 'activity:created':
      // Nothing on the board itself (comment threads / activity feeds own their caches).
      return keep(board);
  }
}

// --- card detail ---------------------------------------------------------------------------------

/** The card an event is about, if any (to reach its `['card', cardId]` detail cache). */
export function cardIdOfEvent(event: BoardRoomEvent): string | null {
  switch (event.name) {
    case 'card:created':
    case 'card:updated':
    case 'card:moved':
      return event.envelope.data.card.id;
    case 'card:deleted':
    case 'comment:deleted':
    case 'attachment:deleted':
    case 'checklist:changed':
      return event.envelope.data.cardId;
    case 'comment:created':
    case 'comment:updated':
      return event.envelope.data.comment.cardId;
    case 'attachment:created':
      return event.envelope.data.attachment.cardId;
    default:
      return null;
  }
}

export interface CardDetailOutcome {
  /** New detail; `null` = the card is gone (drop the query); same object = unchanged. */
  detail: CardDetailDto | null;
  /** The detail cannot be patched from the event: refetch it (after in-flight mutations). */
  refetch: boolean;
}

/**
 * Patches an open card's `CardDetailDto`. `card:updated` without `description` keeps the cached
 * description (the field is only sent when it changed; `null` means it was cleared).
 */
export function applyCardDetailEvent(
  detail: CardDetailDto,
  event: BoardRoomEvent,
  ctx: ApplyContext,
): CardDetailOutcome {
  const same: CardDetailOutcome = { detail, refetch: false };
  if (cardIdOfEvent(event) !== detail.id) {
    return same;
  }
  switch (event.name) {
    case 'card:created':
    case 'card:updated':
    case 'card:moved': {
      // The checklist has its own event (see `replaceCard` in board-cache.ts).
      const { checklistTotal, checklistDone } = detail;
      const card = { ...event.envelope.data.card, checklistTotal, checklistDone };
      if (ctx.isInFlight(card.id)) {
        return { detail, refetch: true };
      }
      if (card.updatedAt < detail.updatedAt) {
        return same;
      }
      const sent = event.name === 'card:updated' ? event.envelope.data.description : undefined;
      if (sent !== undefined) {
        return { detail: { ...detail, ...card, description: sent }, refetch: false };
      }
      if (!card.hasDescription) {
        return { detail: { ...detail, ...card, description: null }, refetch: false };
      }
      // Has a description now but none was sent and we hold none: fetch it.
      return { detail: { ...detail, ...card }, refetch: detail.description === null };
    }
    case 'card:deleted':
      return { detail: null, refetch: false };
    case 'comment:created':
    case 'comment:deleted': {
      const commentCount = Math.max(
        0,
        detail.commentCount + (event.name === 'comment:created' ? 1 : -1),
      );
      return commentCount === detail.commentCount
        ? same
        : { detail: { ...detail, commentCount }, refetch: false };
    }
    case 'attachment:created':
    case 'attachment:deleted':
      // The attachment list and its order belong to the attachments feature: refetch the detail.
      return { detail, refetch: true };
    case 'checklist:changed': {
      const { data, occurredAt } = event.envelope;
      return acceptsChecklistEvent(data, occurredAt, ctx, detail.checklist)
        ? { detail: withChecklist(detail, data.items), refetch: false }
        : { detail, refetch: true };
    }
    default:
      return same;
  }
}
