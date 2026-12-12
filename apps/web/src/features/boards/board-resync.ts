import type { QueryClient } from '@tanstack/react-query';
import { isApiError } from '../../lib/api-error';
import { queryKeys } from '../../lib/query-keys';

/**
 * A wanted board refetch, kept until a refetch really SUCCEEDED (spec 5.6, US-RT-03 AC1):
 * - `waiting`: some optimistic board mutation is in flight; refetching now would bring back
 *   server state those mutations are about to replace (flicker).
 * - `fetching`: the refetch runs. If a mutation's `onMutate` cancels it (`cancelQueries` reverts
 *   the query and the optimistic write clears `isInvalidated`), the resync goes back to
 *   `waiting` instead of being lost. A transient failure (network, 5xx) is retried with backoff.
 */
interface PendingResync {
  phase: 'waiting' | 'fetching';
  /** `['card', id]` queries (and their sub-keys: comments, activities) refetched in the next round. */
  cardIds: Set<string>;
  /** Asked again while fetching: the running GET may predate the reason, do one more round. */
  again: boolean;
  errors: number;
  cleanup: (() => void) | null;
}

const MAX_ERROR_RETRIES = 3;
const ERROR_RETRY_BASE_MS = 1000;

const pendingResyncs = new Map<string, PendingResync>();

export interface BoardResyncOptions {
  /** Card detail queries to refetch together with the board (open card modal, reconnect). */
  cardIds?: Iterable<string>;
}

function isBoardKey(key: readonly unknown[], boardId: string): boolean {
  return key.length === 2 && key[0] === 'board' && key[1] === boardId;
}

function finish(boardId: string, entry: PendingResync): void {
  entry.cleanup?.();
  entry.cleanup = null;
  if (pendingResyncs.get(boardId) === entry) {
    pendingResyncs.delete(boardId);
  }
}

function startFetch(queryClient: QueryClient, boardId: string, entry: PendingResync): void {
  entry.phase = 'fetching';
  entry.again = false;
  const boardKey = queryKeys.board(boardId);
  for (const cardId of entry.cardIds) {
    void queryClient.invalidateQueries({ queryKey: queryKeys.card(cardId) });
  }
  entry.cardIds.clear();

  const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || !isBoardKey(event.query.queryKey, boardId)) {
      return;
    }
    const { action } = event;
    if (action.type === 'success' && !action.manual) {
      if (entry.again) {
        unsubscribe();
        waitThenFetch(queryClient, boardId, entry);
      } else {
        finish(boardId, entry);
      }
    } else if (action.type === 'error') {
      unsubscribe();
      const permanent = isApiError(action.error) && action.error.isClientError; // e.g. 404
      if (permanent || entry.errors >= MAX_ERROR_RETRIES) {
        finish(boardId, entry); // the page shows the error; reconnect / focus fetch again
        return;
      }
      const delay = ERROR_RETRY_BASE_MS * 2 ** entry.errors;
      entry.errors += 1;
      entry.phase = 'waiting';
      const timer = setTimeout(() => waitThenFetch(queryClient, boardId, entry), delay);
      entry.cleanup = () => clearTimeout(timer);
    } else if (action.type === 'setState' && event.query.state.fetchStatus === 'idle') {
      // Cancelled with revert (a mutation started): try again once mutations settle.
      unsubscribe();
      waitThenFetch(queryClient, boardId, entry);
    }
  });
  entry.cleanup = unsubscribe;

  const before = queryClient.getQueryState(boardKey);
  void queryClient.invalidateQueries({ queryKey: boardKey, exact: true });
  // A first load still running is joined, not restarted (TanStack only cancels a refetch when
  // the query has data): it may predate the reason for this resync, so do one more round.
  if (before && before.fetchStatus !== 'idle' && before.data === undefined) {
    entry.again = true;
  }
  const status = queryClient.getQueryState(boardKey)?.fetchStatus;
  if (status !== 'fetching' && status !== 'paused') {
    // No active observer (board page closed): marking the query stale is enough.
    finish(boardId, entry);
  }
}

function waitThenFetch(queryClient: QueryClient, boardId: string, entry: PendingResync): void {
  entry.phase = 'waiting';
  const boardKey = queryKeys.board(boardId);
  let unsubscribe: (() => void) | null = null;
  const tryRun = () => {
    if (
      pendingResyncs.get(boardId) !== entry ||
      entry.phase !== 'waiting' ||
      queryClient.isMutating({ mutationKey: boardKey }) > 0
    ) {
      return;
    }
    unsubscribe?.();
    unsubscribe = null;
    startFetch(queryClient, boardId, entry);
  };
  unsubscribe = queryClient.getMutationCache().subscribe(tryRun);
  entry.cleanup = () => unsubscribe?.();
  // The mutation that asked is still "pending" while its callbacks run: check again right after.
  setTimeout(tryRun, 0);
}

/**
 * Refetches the board once NO board mutation is in flight any more, and keeps trying until a
 * refetch succeeded (see `PendingResync`). Several requests for the same board collapse into one
 * refetch. React-free, so the realtime sync (reconnect, unknown entity, conflicting event) and
 * the mutation error path (409, network) share it.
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
    if (existing.phase === 'fetching') {
      existing.again = true;
    }
    return;
  }
  const entry: PendingResync = {
    phase: 'waiting',
    cardIds: new Set(options.cardIds ?? []),
    again: false,
    errors: 0,
    cleanup: null,
  };
  pendingResyncs.set(boardId, entry);
  waitThenFetch(queryClient, boardId, entry);
}
