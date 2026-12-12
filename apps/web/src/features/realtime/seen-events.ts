/**
 * `eventId`s already handled by this tab (spec 5.6 rule 2): an LRU of the last 200 ids, so a
 * duplicate delivery (or two listeners of the same event) is applied once. React-free.
 */
const CAPACITY = 200;

const seen = new Set<string>();

/** Returns `true` the first time `eventId` is seen, `false` for a duplicate. */
export function markEventSeen(eventId: string): boolean {
  if (seen.has(eventId)) {
    // Refresh its recency: a Set iterates in insertion order, oldest first.
    seen.delete(eventId);
    seen.add(eventId);
    return false;
  }
  seen.add(eventId);
  if (seen.size > CAPACITY) {
    const oldest = seen.values().next();
    if (!oldest.done) {
      seen.delete(oldest.value);
    }
  }
  return true;
}
