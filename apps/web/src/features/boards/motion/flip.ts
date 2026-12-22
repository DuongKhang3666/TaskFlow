/**
 * Geometry of the board motion (US-UI-01, ADR-26), FLIP technique: First and Last boxes of every
 * list and card around a DOM change decide what slides from where. Pure, DOM-free.
 */
export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface PlacedCard {
  listId: string;
  box: Box;
}

export interface BoardLayout {
  lists: ReadonlyMap<string, Box>;
  cards: ReadonlyMap<string, PlacedCard>;
}

export interface Offset {
  x: number;
  y: number;
}

/** Shifts below this are layout rounding, not movement. */
const MIN_SHIFT_PX = 1;

export function intersects(box: Box, viewport: Box): boolean {
  return (
    box.left < viewport.left + viewport.width &&
    box.left + box.width > viewport.left &&
    box.top < viewport.top + viewport.height &&
    box.top + box.height > viewport.top
  );
}

/** Translation that puts an element now at `last` back where it was, or `null` when it stayed. */
export function invert(first: Box, last: Box): Offset | null {
  const x = first.left - last.left;
  const y = first.top - last.top;
  return Math.abs(x) < MIN_SHIFT_PX && Math.abs(y) < MIN_SHIFT_PX ? null : { x, y };
}

export type CardMotion =
  /** Stayed in its list: slides inside it. */
  | { id: string; kind: 'slide'; from: Offset }
  /** Changed list: crosses the board (above the lists, which clip their content). */
  | { id: string; kind: 'travel'; from: Offset }
  | { id: string; kind: 'enter' }
  | { id: string; kind: 'exit' };

export type ListMotion =
  { id: string; kind: 'slide'; from: Offset } | { id: string; kind: 'enter' | 'exit' };

export function planLists(first: BoardLayout, last: BoardLayout, viewport: Box): ListMotion[] {
  const plan: ListMotion[] = [];
  for (const [id, box] of last.lists) {
    const before = first.lists.get(id);
    if (!before) {
      if (intersects(box, viewport)) {
        plan.push({ id, kind: 'enter' });
      }
      continue;
    }
    // Lists only trade places sideways; their height follows their cards.
    const from = invert({ ...before, top: box.top }, box);
    if (from && (intersects(before, viewport) || intersects(box, viewport))) {
      plan.push({ id, kind: 'slide', from });
    }
  }
  for (const [id, box] of first.lists) {
    if (!last.lists.has(id) && intersects(box, viewport)) {
      plan.push({ id, kind: 'exit' });
    }
  }
  return plan;
}

export function planCards(first: BoardLayout, last: BoardLayout, viewport: Box): CardMotion[] {
  const plan: CardMotion[] = [];
  for (const [id, card] of last.cards) {
    const before = first.cards.get(id);
    if (!before) {
      // The cards of a list that just appeared come in with it.
      if (first.lists.has(card.listId) && intersects(card.box, viewport)) {
        plan.push({ id, kind: 'enter' });
      }
      continue;
    }
    if (!intersects(before.box, viewport) && !intersects(card.box, viewport)) {
      continue;
    }
    if (before.listId !== card.listId) {
      const from = invert(before.box, card.box);
      if (from) {
        plan.push({ id, kind: 'travel', from });
      }
      continue;
    }
    // Inside a list that moves itself, only the shift relative to that list is left to play.
    const listBefore = first.lists.get(card.listId);
    const listAfter = last.lists.get(card.listId);
    const shift = listBefore && listAfter ? listBefore.left - listAfter.left : 0;
    const from = invert({ ...before.box, left: before.box.left - shift }, card.box);
    if (from) {
      plan.push({ id, kind: 'slide', from });
    }
  }
  for (const [id, card] of first.cards) {
    if (!last.cards.has(id) && last.lists.has(card.listId) && intersects(card.box, viewport)) {
      plan.push({ id, kind: 'exit' });
    }
  }
  return plan;
}
