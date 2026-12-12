import type { BoardDetailDto } from '@taskflow/shared';

/**
 * Ids of lists / cards / labels the SERVER reported as deleted (socket `*:deleted`), per tab.
 * React-free. A deleted entity must never come back (spec 5.6):
 * - the rollback of a failed optimistic mutation re-inserts entities from its snapshot;
 * - a board GET that read the database just before the delete answers after the event.
 * Both paths pass their result through `withoutDeleted`. Ids are uuids that are never reused,
 * so a tombstone cannot hide a different entity; entries expire after a minute.
 */
const TOMBSTONE_TTL_MS = 60_000;

const deleted = new Map<string, number>();

function prune(now: number): void {
  for (const [id, expiresAt] of deleted) {
    if (expiresAt <= now) {
      deleted.delete(id);
    }
  }
}

export function markDeleted(ids: Iterable<string>, now: number = Date.now()): void {
  prune(now);
  for (const id of ids) {
    deleted.set(id, now + TOMBSTONE_TTL_MS);
  }
}

export function isDeleted(id: string, now: number = Date.now()): boolean {
  const expiresAt = deleted.get(id);
  return expiresAt !== undefined && expiresAt > now;
}

/** Drops tombstoned lists, cards (also those of a tombstoned list) and labels. Same object if none. */
export function withoutDeleted(board: BoardDetailDto, now: number = Date.now()): BoardDetailDto {
  if (deleted.size === 0) {
    return board;
  }
  const gone = (id: string) => isDeleted(id, now);
  const lists = board.lists.some((list) => gone(list.id))
    ? board.lists.filter((list) => !gone(list.id))
    : board.lists;
  const cards = board.cards.some((card) => gone(card.id) || gone(card.listId))
    ? board.cards.filter((card) => !gone(card.id) && !gone(card.listId))
    : board.cards;
  const labels = board.labels.some((label) => gone(label.id))
    ? board.labels.filter((label) => !gone(label.id))
    : board.labels;
  if (lists === board.lists && cards === board.cards && labels === board.labels) {
    return board;
  }
  return { ...board, lists, cards, labels };
}
