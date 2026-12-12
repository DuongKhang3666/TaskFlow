import type { QueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../lib/query-keys';

interface PendingResync {
  /** `['card', id]` queries (and their sub-keys: comments, activities) refetched together. */
  cardIds: Set<string>;
}

const pendingResyncs = new Map<string, PendingResync>();

export interface BoardResyncOptions {
  /** Card detail queries to refetch together with the board (open card modal, reconnect). */
  cardIds?: Iterable<string>;
}

/**
 * Refetches the board once NO board mutation is in flight any more: refetching earlier would
 * bring back server state that the still-running optimistic changes are about to replace
 * (flicker). Several requests for the same board collapse into one refetch. React-free, so the
 * realtime sync (reconnect, unknown entity, conflicting event) uses the same path (spec 5.6).
 */
export function requestBoardResync(
  queryClient: QueryClient,
  boardId: string,
  options: BoardResyncOptions = {},
): void {
  const existing = pendingResyncs.get(boardId);
  if (existing) {
    for (const id of options.cardIds ?? []) {
      existing.cardIds.add(id);
    }
    return;
  }
  const pending: PendingResync = { cardIds: new Set(options.cardIds ?? []) };
  pendingResyncs.set(boardId, pending);
  const boardKey = queryKeys.board(boardId);
  const mutationCache = queryClient.getMutationCache();
  let unsubscribe: (() => void) | null = null;
  const tryRun = () => {
    if (
      pendingResyncs.get(boardId) !== pending ||
      queryClient.isMutating({ mutationKey: boardKey }) > 0
    ) {
      return;
    }
    pendingResyncs.delete(boardId);
    unsubscribe?.();
    // Active board -> refetched now; inactive -> marked stale and refetched on next mount.
    void queryClient.invalidateQueries({ queryKey: boardKey, exact: true });
    for (const cardId of pending.cardIds) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.card(cardId) });
    }
  };
  unsubscribe = mutationCache.subscribe(tryRun);
  // The mutation that asked is still "pending" while its callbacks run: check again right after.
  setTimeout(tryRun, 0);
}
