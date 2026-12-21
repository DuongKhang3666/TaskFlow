import {
  type BoardDetailDto,
  type BoardDto,
  type CardDetailDto,
  type CardSummaryDto,
  compareByPosition,
  generateKeyAfter,
  type LabelDto,
  type ListColor,
  type ListDto,
  nextListColor,
  positionAfter,
} from '@taskflow/shared';

/**
 * Pure, React-free updates of the `['board', boardId]` cache (`BoardDetailDto`). Used by the
 * optimistic mutations (WP 1.6) and meant to be reused by `apply-board-event.ts` (WP 1.7).
 *
 * Rules:
 * - Every function returns the SAME object when nothing changes, so React/Query see no update.
 * - Untouched lists/cards keep their identity, so memoised columns/cards do not re-render.
 * - Arrays are not kept sorted: views sort with `compareByPosition` (spec 6.4).
 * - Optimistic updates never touch `updatedAt`, and optimistic creates use the epoch
 *   (`OPTIMISTIC_TIMESTAMP`): the rule "apply when `incoming.updatedAt >= cached.updatedAt`"
 *   (spec 5.6) then only ever compares server clocks, and any server value wins over a guess.
 * - `upsert*` (insert or replace) is for creates only. Server answers to updates go through
 *   `replace*`, which never resurrects an entity deleted meanwhile.
 */

/** `createdAt`/`updatedAt` of an optimistic entity: older than any server timestamp. */
export const OPTIMISTIC_TIMESTAMP = new Date(0).toISOString();

/** ISO-8601 UTC strings of the same format compare correctly as strings. */
function isNotOlder(incoming: { updatedAt: string }, cached: { updatedAt: string }): boolean {
  return incoming.updatedAt >= cached.updatedAt;
}

type Positioned = { id: string; position: string };

/** Last item by `(position, id)`, or `null` when empty. */
export function lastItem<T extends Positioned>(items: readonly T[]): T | null {
  let last: T | null = null;
  for (const item of items) {
    if (last === null || compareByPosition(item, last) > 0) {
      last = item;
    }
  }
  return last;
}

/**
 * Position for an item appended after the current last sibling (spec 5.5: new lists/cards always
 * go last). `positionAfter` copes with duplicate keys, which the server allows.
 */
export function appendPosition<T extends Positioned>(siblings: readonly T[]): string {
  const last = lastItem(siblings);
  // `positionAfter` only returns null for an id missing from `siblings`; `last` comes from it.
  return positionAfter(siblings, last?.id ?? null) ?? generateKeyAfter(last?.position ?? null);
}

/** Color the server will give a list appended after `lists` (same rule on both sides). */
export function appendColor(lists: readonly ListDto[]): ListColor {
  return nextListColor(lastItem(lists)?.color ?? null);
}

export function findCard(board: BoardDetailDto, cardId: string): CardSummaryDto | undefined {
  return board.cards.find((card) => card.id === cardId);
}

export function findList(board: BoardDetailDto, listId: string): ListDto | undefined {
  return board.lists.find((list) => list.id === listId);
}

export function cardsOfList(board: BoardDetailDto, listId: string): CardSummaryDto[] {
  return board.cards.filter((card) => card.listId === listId);
}

/** Keeps only the `CardSummaryDto` fields of a `CardDetailDto` (PATCH /cards answers the detail). */
export function toCardSummary(card: CardDetailDto | CardSummaryDto): CardSummaryDto {
  return {
    id: card.id,
    boardId: card.boardId,
    listId: card.listId,
    title: card.title,
    position: card.position,
    dueAt: card.dueAt,
    completedAt: card.completedAt,
    assigneeIds: card.assigneeIds,
    labelIds: card.labelIds,
    commentCount: card.commentCount,
    attachmentCount: card.attachmentCount,
    checklistTotal: card.checklistTotal,
    checklistDone: card.checklistDone,
    hasDescription: card.hasDescription,
    createdById: card.createdById,
    createdAt: card.createdAt,
    updatedAt: card.updatedAt,
  };
}

// --- board ---------------------------------------------------------------------------------------

export function patchBoard(
  board: BoardDetailDto,
  patch: Partial<Pick<BoardDto, 'title' | 'color'>>,
): BoardDetailDto {
  const next = { ...board.board, ...patch };
  if (next.title === board.board.title && next.color === board.board.color) {
    return board;
  }
  return { ...board, board: next };
}

/** Server board answer; ignored when older than the cached one. */
export function replaceBoard(board: BoardDetailDto, dto: BoardDto): BoardDetailDto {
  return board.board.id === dto.id && board.board !== dto && isNotOlder(dto, board.board)
    ? { ...board, board: dto }
    : board;
}

// --- lists ---------------------------------------------------------------------------------------

/** Inserts the list, or replaces the one with the same id. */
export function upsertList(board: BoardDetailDto, list: ListDto): BoardDetailDto {
  const index = board.lists.findIndex((item) => item.id === list.id);
  if (index === -1) {
    return { ...board, lists: [...board.lists, list] };
  }
  if (board.lists[index] === list) {
    return board;
  }
  const lists = board.lists.slice();
  lists[index] = list;
  return { ...board, lists };
}

/** Server answer to a list update: no-op if the list is gone or the answer is older. */
export function replaceList(board: BoardDetailDto, list: ListDto): BoardDetailDto {
  const current = findList(board, list.id);
  return current && isNotOlder(list, current) ? upsertList(board, list) : board;
}

export function patchList(
  board: BoardDetailDto,
  listId: string,
  patch: Partial<Pick<ListDto, 'title' | 'color' | 'position'>>,
): BoardDetailDto {
  const current = findList(board, listId);
  if (!current) {
    return board;
  }
  const next = { ...current, ...patch };
  if (
    next.title === current.title &&
    next.color === current.color &&
    next.position === current.position
  ) {
    return board;
  }
  return upsertList(board, next);
}

/** Removes the list and every card in it (the API cascades too). */
export function removeList(board: BoardDetailDto, listId: string): BoardDetailDto {
  if (!findList(board, listId)) {
    return board;
  }
  return {
    ...board,
    lists: board.lists.filter((list) => list.id !== listId),
    cards: board.cards.some((card) => card.listId === listId)
      ? board.cards.filter((card) => card.listId !== listId)
      : board.cards,
  };
}

/**
 * Client-side mirror of the server move algorithm (spec 5.5) for lists. Returns `null` when the
 * list or `afterListId` is not in the cache: the caller skips the optimistic step and lets the
 * server decide (it answers `409 POSITION_CONFLICT` for an unknown `afterListId`).
 */
export function moveList(
  board: BoardDetailDto,
  listId: string,
  afterListId: string | null,
): BoardDetailDto | null {
  if (!findList(board, listId)) {
    return null;
  }
  const siblings = board.lists.filter((list) => list.id !== listId);
  const position = positionAfter(siblings, afterListId);
  return position === null ? null : patchList(board, listId, { position });
}

// --- cards ---------------------------------------------------------------------------------------

/** Inserts the card, or replaces the one with the same id. */
export function upsertCard(board: BoardDetailDto, card: CardSummaryDto): BoardDetailDto {
  const index = board.cards.findIndex((item) => item.id === card.id);
  if (index === -1) {
    return { ...board, cards: [...board.cards, card] };
  }
  if (board.cards[index] === card) {
    return board;
  }
  const cards = board.cards.slice();
  cards[index] = card;
  return { ...board, cards };
}

/**
 * Server answer to a card update/move: no-op if the card is gone, its (new) list is gone, or the
 * answer is older than what the cache holds. The checklist counters stay as cached: a checklist
 * change does not move `updatedAt` (US-CARD-06 AC3), so an answer written before one of our own
 * toggles would silently undo it; `checklist:changed` and the checklist mutations own them.
 */
export function replaceCard(board: BoardDetailDto, card: CardSummaryDto): BoardDetailDto {
  const current = findCard(board, card.id);
  if (!current || !findList(board, card.listId) || !isNotOlder(card, current)) {
    return board;
  }
  const { checklistTotal, checklistDone } = current;
  return upsertCard(
    board,
    card.checklistTotal === checklistTotal && card.checklistDone === checklistDone
      ? card
      : { ...card, checklistTotal, checklistDone },
  );
}

export function patchCard(
  board: BoardDetailDto,
  cardId: string,
  patch: Partial<Pick<CardSummaryDto, 'title' | 'listId' | 'position'>>,
): BoardDetailDto {
  const current = findCard(board, cardId);
  if (!current) {
    return board;
  }
  const next = { ...current, ...patch };
  if (
    next.title === current.title &&
    next.listId === current.listId &&
    next.position === current.position
  ) {
    return board;
  }
  return upsertCard(board, next);
}

/**
 * Applies `update` to one card. `update` returns the same object when nothing changes; the board
 * then stays the same object too (no re-render).
 */
export function mapCard(
  board: BoardDetailDto,
  cardId: string,
  update: (card: CardSummaryDto) => CardSummaryDto,
): BoardDetailDto {
  const current = findCard(board, cardId);
  if (!current) {
    return board;
  }
  const next = update(current);
  return next === current ? board : upsertCard(board, next);
}

export function removeCard(board: BoardDetailDto, cardId: string): BoardDetailDto {
  if (!findCard(board, cardId)) {
    return board;
  }
  return { ...board, cards: board.cards.filter((card) => card.id !== cardId) };
}

/**
 * Client-side mirror of `CardsService.move` (spec 5.5): the card lands right after `afterCardId`
 * (null = top) in `listId`, between its new neighbours. Returns `null` when the card, the list or
 * `afterCardId` (inside `listId`) is unknown; the server then answers `409 POSITION_CONFLICT`.
 */
export function moveCard(
  board: BoardDetailDto,
  cardId: string,
  listId: string,
  afterCardId: string | null,
): BoardDetailDto | null {
  if (!findCard(board, cardId) || !findList(board, listId)) {
    return null;
  }
  const siblings = board.cards.filter((card) => card.listId === listId && card.id !== cardId);
  const position = positionAfter(siblings, afterCardId);
  return position === null ? null : patchCard(board, cardId, { listId, position });
}

// --- labels ------------------------------------------------------------------------------------

export function findLabel(board: BoardDetailDto, labelId: string): LabelDto | undefined {
  return board.labels.find((label) => label.id === labelId);
}

/** Inserts the label, or replaces the one with the same id (same object when nothing changed). */
export function upsertLabel(board: BoardDetailDto, label: LabelDto): BoardDetailDto {
  const index = board.labels.findIndex((item) => item.id === label.id);
  if (index === -1) {
    return { ...board, labels: [...board.labels, label] };
  }
  const current = board.labels[index];
  if (current === label || (current?.name === label.name && current.color === label.color)) {
    return board;
  }
  const labels = board.labels.slice();
  labels[index] = label;
  return { ...board, labels };
}

/**
 * Server answer to a label update: no-op when the label is gone. `LabelDto` has no `updatedAt`,
 * so there is no freshness guard; a conflicting foreign event resyncs the board instead.
 */
export function replaceLabel(board: BoardDetailDto, label: LabelDto): BoardDetailDto {
  return findLabel(board, label.id) ? upsertLabel(board, label) : board;
}

export function patchLabel(
  board: BoardDetailDto,
  labelId: string,
  patch: Partial<Pick<LabelDto, 'name' | 'color'>>,
): BoardDetailDto {
  const current = findLabel(board, labelId);
  return current ? upsertLabel(board, { ...current, ...patch }) : board;
}

/** Removes the label and strips it from every card's `labelIds` (spec 9.4 `label:deleted`). */
export function removeLabel(board: BoardDetailDto, labelId: string): BoardDetailDto {
  const hasLabel = board.labels.some((label) => label.id === labelId);
  const cardsWithIt = board.cards.some((card) => card.labelIds.includes(labelId));
  if (!hasLabel && !cardsWithIt) {
    return board;
  }
  return {
    ...board,
    labels: hasLabel ? board.labels.filter((label) => label.id !== labelId) : board.labels,
    cards: cardsWithIt
      ? board.cards.map((card) =>
          card.labelIds.includes(labelId)
            ? { ...card, labelIds: card.labelIds.filter((id) => id !== labelId) }
            : card,
        )
      : board.cards,
  };
}

/**
 * Inserts `id` into `ids` at the index it had in `snapshotIds`: right after the nearest earlier
 * neighbour of the snapshot that is still present, else first. Keeps the order the user saw
 * (label picker, label chips) when a removal is undone.
 */
export function insertAtSnapshotIndex<T>(
  items: readonly T[],
  item: T,
  snapshotItems: readonly T[],
  idOf: (value: T) => string,
): T[] {
  const id = idOf(item);
  const snapshotIndex = snapshotItems.findIndex((value) => idOf(value) === id);
  for (let index = snapshotIndex - 1; index >= 0; index -= 1) {
    const before = snapshotItems[index];
    const at = before === undefined ? -1 : items.findIndex((value) => idOf(value) === idOf(before));
    if (at !== -1) {
      return [...items.slice(0, at + 1), item, ...items.slice(at + 1)];
    }
  }
  return snapshotIndex === -1 ? [...items, item] : [item, ...items];
}

const identity = (id: string) => id;

/**
 * Undo of a label delete: re-inserts the label where the snapshot had it and puts it back on the
 * cards that had it in the snapshot (and still exist), at its former place in their `labelIds`.
 * No-op when the label is back already.
 */
export function reinsertLabel(
  board: BoardDetailDto,
  snapshot: BoardDetailDto,
  labelId: string,
): BoardDetailDto {
  const previous = findLabel(snapshot, labelId);
  if (!previous || findLabel(board, labelId)) {
    return board;
  }
  const hadIt = new Map(
    snapshot.cards
      .filter((card) => card.labelIds.includes(labelId))
      .map((card) => [card.id, card.labelIds]),
  );
  return {
    ...board,
    labels: insertAtSnapshotIndex(board.labels, previous, snapshot.labels, (label) => label.id),
    cards:
      hadIt.size === 0
        ? board.cards
        : board.cards.map((card) => {
            const snapshotIds = hadIt.get(card.id);
            return snapshotIds && !card.labelIds.includes(labelId)
              ? {
                  ...card,
                  labelIds: insertAtSnapshotIndex(card.labelIds, labelId, snapshotIds, identity),
                }
              : card;
          }),
  };
}

// --- rollback of deletes (entity-scoped: other in-flight changes survive) -----------------------

/**
 * Undo of a card move: puts the card back where the snapshot had it. Re-inserts it when it
 * vanished meanwhile (e.g. it was dropped into a new list whose create failed and was removed).
 */
export function restoreCardPlace(
  board: BoardDetailDto,
  snapshot: BoardDetailDto,
  cardId: string,
): BoardDetailDto {
  const previous = findCard(snapshot, cardId);
  if (!previous) {
    return board;
  }
  return findCard(board, cardId)
    ? patchCard(board, cardId, { listId: previous.listId, position: previous.position })
    : reinsertCard(board, snapshot, cardId);
}

/** Re-inserts a deleted card from the snapshot (no-op if it is back already or its list is gone). */
export function reinsertCard(
  board: BoardDetailDto,
  snapshot: BoardDetailDto,
  cardId: string,
): BoardDetailDto {
  const previous = findCard(snapshot, cardId);
  if (!previous || findCard(board, cardId) || !findList(board, previous.listId)) {
    return board;
  }
  return upsertCard(board, previous);
}

/** Re-inserts a deleted list and the cards it had in the snapshot. */
export function reinsertList(
  board: BoardDetailDto,
  snapshot: BoardDetailDto,
  listId: string,
): BoardDetailDto {
  const previous = findList(snapshot, listId);
  if (!previous || findList(board, listId)) {
    return board;
  }
  const known = new Set(board.cards.map((card) => card.id));
  const cards = cardsOfList(snapshot, listId).filter((card) => !known.has(card.id));
  return {
    ...board,
    lists: [...board.lists, previous],
    cards: cards.length > 0 ? [...board.cards, ...cards] : board.cards,
  };
}
