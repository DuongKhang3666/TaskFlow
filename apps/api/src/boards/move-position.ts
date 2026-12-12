import { positionAfter } from '@taskflow/shared';

export interface Positioned {
  id: string;
  position: string;
}

/**
 * Position of an item dropped right after `afterId` among `siblings` (spec 5.5, ADR-06/07).
 * Shared by `ListsService.move` and `CardsService.move`; pure, no I/O.
 *
 * - The moved item is removed from the target first, so dropping it "after itself" is a conflict.
 * - `afterId = null` puts it before the first sibling; an empty target yields the first key.
 * - Siblings may share a key after concurrent moves: the item lands after the duplicates, and the
 *   `(position, id)` ordering keeps the result deterministic, so no retry is ever needed.
 *
 * Returns `null` when `afterId` is not one of the siblings (the caller answers 409
 * POSITION_CONFLICT).
 */
export function computeMovePosition(
  siblings: readonly Positioned[],
  movedId: string,
  afterId: string | null,
): string | null {
  return positionAfter(
    siblings.filter((sibling) => sibling.id !== movedId),
    afterId,
  );
}
