/**
 * Pure helpers that turn a drop into the move request of spec 5.5. React-free and dnd-kit-free.
 *
 * The API never receives a position: only `{ listId, afterCardId }` / `{ afterListId }`, where the
 * "after" id is the item right above the dropped one in its new order (`null` = top).
 */

/** Id of the item just before `activeId` in `orderedIds`, `null` at the top or when absent. */
export function computeAfterId(orderedIds: readonly string[], activeId: string): string | null {
  const index = orderedIds.indexOf(activeId);
  return index > 0 ? (orderedIds[index - 1] ?? null) : null;
}

/** Moves the item at `from` to `to` (both indexes in the original array). */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const result = items.slice();
  const [item] = result.splice(from, 1);
  if (item === undefined) {
    return result;
  }
  result.splice(Math.max(0, Math.min(to, result.length)), 0, item);
  return result;
}

/** The container (list id) holding `id`: `id` itself when it is a container, else its parent. */
export function findContainer(
  order: Readonly<Record<string, readonly string[]>>,
  id: string,
): string | null {
  if (id in order) {
    return id;
  }
  for (const [containerId, ids] of Object.entries(order)) {
    if (ids.includes(id)) {
      return containerId;
    }
  }
  return null;
}

/**
 * Moves `activeId` into the container of `overId` (cross-list drag over). When over a card the
 * active card goes before it, or after it if `placeAfter`; when over the list itself, at the end.
 * Returns the same object when nothing changes (no re-render).
 */
export function moveToContainer(
  order: Readonly<Record<string, readonly string[]>>,
  activeId: string,
  overId: string,
  placeAfter: boolean,
): Readonly<Record<string, readonly string[]>> {
  const from = findContainer(order, activeId);
  const to = findContainer(order, overId);
  if (from === null || to === null || from === to) {
    return order;
  }
  const target = order[to] ?? [];
  const overIndex = target.indexOf(overId);
  const insertAt =
    overId === to || overIndex === -1 ? target.length : overIndex + (placeAfter ? 1 : 0);
  return {
    ...order,
    [from]: (order[from] ?? []).filter((id) => id !== activeId),
    [to]: [...target.slice(0, insertAt), activeId, ...target.slice(insertAt)],
  };
}

/** Within one container: puts `activeId` at the index of `overId` (dnd-kit sortable semantics). */
export function reorderWithin(
  ids: readonly string[],
  activeId: string,
  overId: string,
): readonly string[] {
  const from = ids.indexOf(activeId);
  const to = ids.indexOf(overId);
  return from === -1 || to === -1 || from === to ? ids : moveItem(ids, from, to);
}
