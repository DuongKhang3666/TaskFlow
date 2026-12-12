import { generateKeyBetween as libGenerateKeyBetween } from 'fractional-indexing';

/**
 * Fractional positions (ADR-06): base62 strings compared byte-wise.
 * The DB column uses COLLATE "C"; the client compares with plain `<` / `>` (never `localeCompare`).
 */

/** Returns a key strictly between `a` and `b` (null = open end). Throws when `a >= b`. */
export function generateKeyBetween(a: string | null, b: string | null): string {
  if (a !== null && b !== null && a >= b) {
    throw new RangeError(`Invalid position range: "${a}" must sort before "${b}"`);
  }
  return libGenerateKeyBetween(a, b);
}

/** Key for a new item appended after the current last item. */
export function generateKeyAfter(last: string | null): string {
  return generateKeyBetween(last, null);
}

/** Byte-wise comparison matching COLLATE "C". */
export function comparePositions(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Sort comparator for lists/cards: by position, then by id (spec 6.4). */
export function compareByPosition<T extends { position: string; id: string }>(a: T, b: T): number {
  return comparePositions(a.position, b.position) || comparePositions(a.id, b.id);
}

/**
 * Position for an item dropped right after `afterId` inside `siblings` (spec 5.5, ADR-07).
 * `siblings` must not contain the moved item. Returns null when `afterId` is not in `siblings`
 * (the API answers 409 POSITION_CONFLICT in that case).
 */
export function positionAfter<T extends { position: string; id: string }>(
  siblings: readonly T[],
  afterId: string | null,
): string | null {
  const sorted = [...siblings].sort(compareByPosition);
  if (afterId === null) {
    return generateKeyBetween(null, sorted[0]?.position ?? null);
  }
  const index = sorted.findIndex((item) => item.id === afterId);
  const prev = sorted[index];
  if (index === -1 || !prev) {
    return null;
  }
  // Concurrent moves can leave two siblings with the same key: skip to the first strictly
  // greater key so the result is always valid (the item lands after the duplicates).
  const next = sorted.slice(index + 1).find((item) => item.position > prev.position);
  return generateKeyBetween(prev.position, next?.position ?? null);
}
