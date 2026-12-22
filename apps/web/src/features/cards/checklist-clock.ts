/**
 * Newest checklist state this tab has seen per card: the `occurredAt` of the last applied
 * `checklist:changed`, or the `updatedAt` in the answer to a change of our own. React-free.
 *
 * A checklist change does not move the card's `updatedAt` (US-CARD-06 AC3) and the card face has no
 * items to compare, so without it an event that arrives late would put older counters back.
 */
const MAX_CARDS = 500;

const newest = new Map<string, string>();

export function noteChecklistState(cardId: string, at: string): void {
  const known = newest.get(cardId);
  if (known !== undefined && known >= at) {
    return;
  }
  newest.delete(cardId); // re-inserted last: the map stays ordered by use
  newest.set(cardId, at);
  if (newest.size > MAX_CARDS) {
    for (const oldest of newest.keys()) {
      newest.delete(oldest);
      break;
    }
  }
}

/** Something newer than `at` is on screen already. */
export function isChecklistStateNewer(cardId: string, at: string): boolean {
  const known = newest.get(cardId);
  return known !== undefined && known > at;
}
