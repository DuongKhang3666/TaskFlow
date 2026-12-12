import {
  type BoardDetailDto,
  type CardSummaryDto,
  compareByPosition,
  type ListDto,
} from '@taskflow/shared';

/** What the board renders: lists in order and, per list, its cards in order. Pure, React-free. */
export interface BoardView {
  lists: ListDto[];
  cardsByList: Record<string, CardSummaryDto[]>;
  cardById: Map<string, CardSummaryDto>;
}

/** Sorts lists and groups cards by list, both with the spec 6.4 comparator (never localeCompare). */
export function buildBoardView(board: BoardDetailDto): BoardView {
  const lists = [...board.lists].sort(compareByPosition);
  const cardsByList: Record<string, CardSummaryDto[]> = {};
  for (const list of lists) {
    cardsByList[list.id] = [];
  }
  const cardById = new Map<string, CardSummaryDto>();
  for (const card of board.cards) {
    cardById.set(card.id, card);
    cardsByList[card.listId]?.push(card);
  }
  for (const cards of Object.values(cardsByList)) {
    cards.sort(compareByPosition);
  }
  return { lists, cardsByList, cardById };
}

/** Card ids per list, in display order (the shape used while dragging). */
export function idsByList(view: BoardView): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  for (const list of view.lists) {
    result[list.id] = (view.cardsByList[list.id] ?? []).map((card) => card.id);
  }
  return result;
}

/**
 * Applies a drag preview (ids per list) on top of the cached view. Cards deleted meanwhile are
 * dropped; cards that appeared meanwhile (not in the preview) keep their cached place at the end.
 */
export function applyCardOrder(
  view: BoardView,
  order: Readonly<Record<string, readonly string[]>>,
): Record<string, CardSummaryDto[]> {
  const placed = new Set<string>();
  const result: Record<string, CardSummaryDto[]> = {};
  for (const list of view.lists) {
    const cards: CardSummaryDto[] = [];
    for (const id of order[list.id] ?? []) {
      const card = view.cardById.get(id);
      if (card && !placed.has(id)) {
        placed.add(id);
        cards.push(card);
      }
    }
    result[list.id] = cards;
  }
  for (const list of view.lists) {
    for (const card of view.cardsByList[list.id] ?? []) {
      if (!placed.has(card.id)) {
        result[list.id]?.push(card);
      }
    }
  }
  return result;
}

/** Orders lists by a drag preview of list ids; unknown/new lists keep their cached order at the end. */
export function applyListOrder(lists: readonly ListDto[], order: readonly string[]): ListDto[] {
  const byId = new Map(lists.map((list) => [list.id, list]));
  const result: ListDto[] = [];
  for (const id of order) {
    const list = byId.get(id);
    if (list) {
      result.push(list);
      byId.delete(id);
    }
  }
  return [...result, ...lists.filter((list) => byId.has(list.id))];
}

/** Shallow equality of two arrays (same length, same items by identity). */
export function sameItems<T>(a: readonly T[], b: readonly T[]): boolean {
  return a === b || (a.length === b.length && a.every((item, index) => item === b[index]));
}
