import {
  type CardDetailDto,
  type CardSummaryDto,
  type ChecklistItemDto,
  compareByPosition,
  positionAfter,
} from '@taskflow/shared';

/**
 * Pure, React-free updates of a card's checklist (US-CARD-06): the items live in the
 * `['card', id]` detail, the card face only needs `checklistTotal` / `checklistDone`. Every
 * function returns the SAME object when nothing changes. Optimistic patches never touch
 * `updatedAt` (see board-cache.ts), so a server value always wins.
 */

export interface ChecklistCounts {
  checklistTotal: number;
  checklistDone: number;
}

export function checklistCounts(items: readonly ChecklistItemDto[]): ChecklistCounts {
  return {
    checklistTotal: items.length,
    checklistDone: items.reduce((done, item) => done + (item.done ? 1 : 0), 0),
  };
}

export function withChecklistCounts<T extends CardSummaryDto>(
  card: T,
  { checklistTotal, checklistDone }: ChecklistCounts,
): T {
  return card.checklistTotal === checklistTotal && card.checklistDone === checklistDone
    ? card
    : { ...card, checklistTotal, checklistDone };
}

/** Relative change of the card face counters (the board has no items to count). */
export function bumpChecklistCounts<T extends CardSummaryDto>(
  card: T,
  total: number,
  done: number,
): T {
  return withChecklistCounts(card, {
    checklistTotal: Math.max(0, card.checklistTotal + total),
    checklistDone: Math.max(0, card.checklistDone + done),
  });
}

/** Replaces the items, sorted, and keeps the counters of the detail in step. */
export function withChecklist(
  detail: CardDetailDto,
  items: readonly ChecklistItemDto[],
): CardDetailDto {
  const checklist = [...items].sort(compareByPosition);
  return { ...detail, checklist, ...checklistCounts(checklist) };
}

export function findChecklistItem(
  detail: CardDetailDto,
  itemId: string,
): ChecklistItemDto | undefined {
  return detail.checklist.find((item) => item.id === itemId);
}

/** Inserts the item, or replaces the one with the same id. */
export function upsertChecklistItem(detail: CardDetailDto, item: ChecklistItemDto): CardDetailDto {
  if (findChecklistItem(detail, item.id) === item) {
    return detail;
  }
  return withChecklist(detail, [
    ...detail.checklist.filter((current) => current.id !== item.id),
    item,
  ]);
}

/** Server answer to an update: no-op when the item is gone or the answer is older. */
export function replaceChecklistItem(detail: CardDetailDto, item: ChecklistItemDto): CardDetailDto {
  const current = findChecklistItem(detail, item.id);
  return current && item.updatedAt >= current.updatedAt
    ? upsertChecklistItem(detail, item)
    : detail;
}

export function patchChecklistItem(
  detail: CardDetailDto,
  itemId: string,
  patch: Partial<Pick<ChecklistItemDto, 'title' | 'done' | 'position'>>,
): CardDetailDto {
  const current = findChecklistItem(detail, itemId);
  if (!current) {
    return detail;
  }
  const next = { ...current, ...patch };
  return next.title === current.title &&
    next.done === current.done &&
    next.position === current.position
    ? detail
    : upsertChecklistItem(detail, next);
}

export function removeChecklistItem(detail: CardDetailDto, itemId: string): CardDetailDto {
  return findChecklistItem(detail, itemId)
    ? withChecklist(
        detail,
        detail.checklist.filter((item) => item.id !== itemId),
      )
    : detail;
}

/** Undo of a delete: the item comes back at its position (no-op when it is back already). */
export function reinsertChecklistItem(
  detail: CardDetailDto,
  snapshot: CardDetailDto,
  itemId: string,
): CardDetailDto {
  const previous = findChecklistItem(snapshot, itemId);
  return previous && !findChecklistItem(detail, itemId)
    ? upsertChecklistItem(detail, previous)
    : detail;
}

/** Client-side mirror of the server move (spec 5.5); unchanged when an id is unknown. */
export function moveChecklistItem(
  detail: CardDetailDto,
  itemId: string,
  afterItemId: string | null,
): CardDetailDto {
  const siblings = detail.checklist.filter((item) => item.id !== itemId);
  const position = positionAfter(siblings, afterItemId);
  return position === null ? detail : patchChecklistItem(detail, itemId, { position });
}

// --- realtime (`checklist:changed`, ADR-27) -------------------------------------------------------

/** What the reducer must know about this tab to judge a `checklist:changed` event. */
export interface ChecklistEventContext {
  /** This tab has a change of the item in flight. */
  isInFlight: (itemId: string) => boolean;
  /** The item is known to be deleted. */
  isDeleted: (itemId: string) => boolean;
  /** Something newer than `at` is on screen (`checklist-clock.ts`). */
  isChecklistStateNewer: (cardId: string, at: string) => boolean;
}

/**
 * Can the whole-checklist payload of an event replace what is on screen? Not when it is older than
 * that (late delivery, or our own answer overtook it), not when it brings a deleted item back, and
 * not while this tab changes one of its items (it would undo it on screen). In all these cases the
 * caller refetches once its mutations settled. The card's `updatedAt` plays no part: a checklist
 * change does not move it (US-CARD-06 AC3).
 */
export function acceptsChecklistEvent(
  { cardId, items }: { cardId: string; items: readonly ChecklistItemDto[] },
  occurredAt: string,
  context: ChecklistEventContext,
  /** The items on screen, when the card is open. */
  cached: readonly ChecklistItemDto[] = [],
): boolean {
  return (
    !context.isChecklistStateNewer(cardId, occurredAt) &&
    !items.some((item) => context.isInFlight(item.id) || context.isDeleted(item.id)) &&
    !cached.some((item) => context.isInFlight(item.id) || item.updatedAt > occurredAt)
  );
}
