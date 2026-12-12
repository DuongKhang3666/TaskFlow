import { type BoardDetailDto, ErrorCode } from '@taskflow/shared';
import { type QueryClient, useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from '../../components/ui/Toaster';
import { isApiError } from '../../lib/api-error';
import { queryKeys } from '../../lib/query-keys';
import {
  beginMutation,
  endMutation,
  enqueue,
  hasCreateFailed,
  isCreateFailedError,
  trackCreate,
} from './mutation-chains';

/** Every board mutation carries the `X-Client-Mutation-Id` it will send (from `createMutationId()`). */
export interface BoardMutationVars {
  mutationId: string;
}

export type BoardMutationKind = 'create' | 'update' | 'delete';

export interface BoardMutationConfig<TVars extends BoardMutationVars, TData> {
  boardId: string;
  kind: BoardMutationKind;
  /** The list / card / board this mutation changes. */
  entityId: (vars: TVars) => string;
  /** Other entities that must exist on the server first (e.g. the list of a new card). */
  dependsOn?: (vars: TVars) => ReadonlyArray<string | null | undefined>;
  request: (vars: TVars) => Promise<TData>;
  /** Optimistic change; `null` / same object = nothing to show before the server answers. */
  optimistic: (board: BoardDetailDto, vars: TVars) => BoardDetailDto | null;
  /** Entity-scoped undo, applied to the CURRENT cache (other in-flight changes survive). */
  rollback: (board: BoardDetailDto, snapshot: BoardDetailDto, vars: TVars) => BoardDetailDto;
  /** Writes the server entity into the cache (spec 5.5 `onSuccess`). */
  commit?: (board: BoardDetailDto, data: TData, vars: TVars) => BoardDetailDto;
  /** Side caches to update with the server answer (e.g. the workspace board list). */
  onServerData?: (data: TData, vars: TVars) => void;
  /** Runs after the rollback of a reported failure (e.g. give the typed title back). */
  onFailed?: (vars: TVars) => void;
}

interface Context {
  snapshot: BoardDetailDto | undefined;
}

/** Codes after which our cached board is known to be stale: refetch it (spec 5.5, US-BOARD-04 AC4). */
const RESYNC_CODES: ReadonlySet<string> = new Set([
  ErrorCode.POSITION_CONFLICT,
  ErrorCode.NOT_FOUND,
  ErrorCode.LIST_BOARD_MISMATCH,
]);

const pendingResyncs = new Set<string>();

/**
 * Refetches the board once NO board mutation is in flight any more: refetching earlier would
 * bring back server state that the still-running optimistic changes are about to replace
 * (flicker). Several requests for the same board collapse into one refetch.
 */
export function requestBoardResync(queryClient: QueryClient, boardId: string): void {
  if (pendingResyncs.has(boardId)) {
    return;
  }
  pendingResyncs.add(boardId);
  const boardKey = queryKeys.board(boardId);
  const mutationCache = queryClient.getMutationCache();
  let unsubscribe: (() => void) | null = null;
  const tryRun = () => {
    if (!pendingResyncs.has(boardId) || queryClient.isMutating({ mutationKey: boardKey }) > 0) {
      return;
    }
    pendingResyncs.delete(boardId);
    unsubscribe?.();
    // Active board -> refetched now; inactive -> marked stale and refetched on next mount.
    void queryClient.invalidateQueries({ queryKey: boardKey, exact: true });
  };
  unsubscribe = mutationCache.subscribe(tryRun);
  // The mutation that asked is still "pending" while its callbacks run: check again right after.
  setTimeout(tryRun, 0);
}

/**
 * The optimistic pattern of spec 5.5 / 6.4 for everything stored in `['board', boardId]`:
 * `onMutate` cancels board fetches, snapshots and applies the change; `onError` rolls the entity
 * back, toasts the error code and refetches on 409/404/422 (deferred until no board mutation is
 * in flight); `onSuccess` writes the server value. No board invalidation after a success.
 */
export function useBoardMutation<TVars extends BoardMutationVars, TData>(
  config: BoardMutationConfig<TVars, TData>,
) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const {
    boardId,
    kind,
    entityId,
    dependsOn,
    request,
    optimistic,
    rollback,
    commit,
    onServerData,
    onFailed,
  } = config;
  const boardKey = queryKeys.board(boardId);

  const resync = () => requestBoardResync(queryClient, boardId);

  return useMutation<TData, unknown, TVars, Context>({
    mutationKey: boardKey,
    mutationFn: (vars) => {
      const id = entityId(vars);
      const deps = dependsOn?.(vars) ?? [];
      if (kind === 'create') {
        return trackCreate(
          id,
          enqueue(id, deps, () => request(vars)),
        );
      }
      return enqueue(id, [id, ...deps], () => request(vars));
    },
    onMutate: async (vars) => {
      beginMutation(entityId(vars), vars.mutationId);
      await queryClient.cancelQueries({ queryKey: boardKey, exact: true });
      const snapshot = queryClient.getQueryData<BoardDetailDto>(boardKey);
      if (snapshot) {
        const next = optimistic(snapshot, vars);
        if (next && next !== snapshot) {
          queryClient.setQueryData(boardKey, next);
        }
      }
      return { snapshot };
    },
    onError: (error, vars, context) => {
      const id = entityId(vars);
      const outcome = endMutation(id, vars.mutationId, true);
      const snapshot = context?.snapshot;
      // `CreateFailedError`: an entity this request waited for was never created; that create
      // already toasted. If it was THIS entity, its create rollback removed it: nothing to undo.
      const dependencyFailed = isCreateFailedError(error);
      const ownCreateFailed = dependencyFailed && kind !== 'create' && hasCreateFailed(id);
      const mayRollback =
        kind === 'create' || (!ownCreateFailed && (kind === 'delete' || outcome.isLatest));
      if (snapshot && mayRollback) {
        queryClient.setQueryData<BoardDetailDto>(boardKey, (current) =>
          current ? rollback(current, snapshot, vars) : current,
        );
      }
      if (dependencyFailed) {
        if (kind !== 'create' && !ownCreateFailed) {
          resync();
        }
        return;
      }
      toast.apiError(error);
      onFailed?.(vars);
      // A create that failed without a 4xx (network, 5xx) may still exist on the server.
      const createMayExist = kind === 'create' && !(isApiError(error) && error.isClientError);
      if (
        outcome.needsResync ||
        createMayExist ||
        (isApiError(error) && RESYNC_CODES.has(error.code))
      ) {
        resync();
      }
    },
    onSuccess: (data, vars) => {
      const outcome = endMutation(entityId(vars), vars.mutationId, false);
      onServerData?.(data, vars);
      if (commit && outcome.isLatest) {
        queryClient.setQueryData<BoardDetailDto>(boardKey, (current) =>
          current ? commit(current, data, vars) : current,
        );
      }
      if (outcome.needsResync) {
        resync();
      }
    },
  });
}
