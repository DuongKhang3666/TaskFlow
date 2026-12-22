import { type BoardDetailDto, type CardDetailDto, ErrorCode } from '@taskflow/shared';
import { type QueryKey, useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from '../../components/ui/Toaster';
import { isApiError } from '../../lib/api-error';
import { queryKeys } from '../../lib/query-keys';
import { requestBoardResync } from './board-resync';
import { withoutDeleted } from './deleted-entities';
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

/**
 * The same mutation applied to an open card's `['card', cardId]` detail (WP 2.2), with the same
 * snapshot / entity-scoped rollback / server-value rules as the board cache. Skipped when the
 * detail is not cached.
 */
export interface CardDetailMutationConfig<TVars, TData> {
  cardId: (vars: TVars) => string;
  optimistic: (detail: CardDetailDto, vars: TVars) => CardDetailDto;
  rollback: (detail: CardDetailDto, snapshot: CardDetailDto, vars: TVars) => CardDetailDto;
  commit?: (detail: CardDetailDto, data: TData, vars: TVars) => CardDetailDto;
}

/**
 * One more cache of a card changed by the same mutation (`['card', cardId, ...]`, e.g. its comment
 * thread, WP 2.3), with the same rules as the card detail: its refetch is cancelled, it is
 * snapshotted, rolled back per entity and given the server value. When the board is resynced
 * because of this mutation, the card's queries (sub-keys included) are refetched with it, i.e.
 * only once no board mutation is in flight. Skipped when the cache is empty.
 */
export interface SideCacheMutationConfig<TVars, TData, TCache> {
  /** The card that owns the cache. */
  cardId: (vars: TVars) => string;
  queryKey: (vars: TVars) => QueryKey;
  optimistic: (cache: TCache, vars: TVars) => TCache;
  rollback: (cache: TCache, snapshot: TCache, vars: TVars) => TCache;
  commit?: (cache: TCache, data: TData, vars: TVars) => TCache;
}

export interface BoardMutationConfig<TVars extends BoardMutationVars, TData, TSide = never> {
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
  /** Mirror of the mutation on the card detail cache (card modal). */
  detail?: CardDetailMutationConfig<TVars, TData>;
  /** Another cache this mutation changes (see `SideCacheMutationConfig`). */
  side?: SideCacheMutationConfig<TVars, TData, TSide>;
  /** Side caches to update with the server answer (e.g. the workspace board list). */
  onServerData?: (data: TData, vars: TVars) => void;
  /** Runs after the rollback of a reported failure (e.g. give the typed title back). */
  onFailed?: (vars: TVars) => void;
}

interface Context<TSide> {
  snapshot: BoardDetailDto | undefined;
  detailSnapshot: CardDetailDto | undefined;
  /** A refetch of the card detail was cancelled by `onMutate`: run it again once settled. */
  detailRefetchCancelled: boolean;
  sideSnapshot: TSide | undefined;
  /** Same for the side cache. */
  sideRefetchCancelled: boolean;
}

/** Only a REFETCH is cancelled: cancelling a first load would leave its view empty. */
function isRefetching(state: { data: unknown; fetchStatus: string } | undefined): boolean {
  return state?.data !== undefined && state.fetchStatus === 'fetching';
}

/**
 * Codes after which our cached board is known to be stale: refetch it (spec 5.5, US-BOARD-04 AC4).
 * `ASSIGNEE_NOT_MEMBER`: the board's member list is outdated (someone left / was removed).
 * `TARGET_NOT_MEMBER`: the same for someone mentioned in a comment.
 * `LABEL_BOARD_MISMATCH`: the label is not (or no longer) one of this board's labels.
 * `CHECKLIST_FULL`: others filled the checklist and we missed it.
 */
const RESYNC_CODES: ReadonlySet<string> = new Set([
  ErrorCode.POSITION_CONFLICT,
  ErrorCode.NOT_FOUND,
  ErrorCode.LIST_BOARD_MISMATCH,
  ErrorCode.ASSIGNEE_NOT_MEMBER,
  ErrorCode.TARGET_NOT_MEMBER,
  ErrorCode.LABEL_BOARD_MISMATCH,
  ErrorCode.CHECKLIST_FULL,
]);

/**
 * The optimistic pattern of spec 5.5 / 6.4 for everything stored in `['board', boardId]`:
 * `onMutate` cancels board fetches, snapshots and applies the change; `onError` rolls the entity
 * back, toasts the error code and refetches on 409/404/422 (deferred until no board mutation is
 * in flight); `onSuccess` writes the server value. No board invalidation after a success.
 */
export function useBoardMutation<TVars extends BoardMutationVars, TData, TSide = never>(
  config: BoardMutationConfig<TVars, TData, TSide>,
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
    detail,
    side,
    onServerData,
    onFailed,
  } = config;
  const boardKey = queryKeys.board(boardId);

  /** Refetches the board, and the card detail / side cache this mutation also changed. */
  const resync = (vars: TVars) => {
    const cardIds = new Set<string>();
    if (detail) cardIds.add(detail.cardId(vars));
    if (side) cardIds.add(side.cardId(vars));
    requestBoardResync(queryClient, boardId, { cardIds });
  };

  const updateSide = (vars: TVars, update: (current: TSide) => TSide) => {
    if (side) {
      queryClient.setQueryData<TSide>(side.queryKey(vars), (current) =>
        current === undefined ? current : update(current),
      );
    }
  };

  const updateDetail = (vars: TVars, update: (current: CardDetailDto) => CardDetailDto) => {
    if (detail) {
      queryClient.setQueryData<CardDetailDto>(queryKeys.card(detail.cardId(vars)), (current) =>
        current ? update(current) : current,
      );
    }
  };

  return useMutation<TData, unknown, TVars, Context<TSide>>({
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
      const cardKey = detail ? queryKeys.card(detail.cardId(vars)) : null;
      const sideKey = side ? side.queryKey(vars) : null;
      // Only a REFETCH of the detail is cancelled (it would overwrite the optimistic value with
      // older data); a first load is left alone, cancelling it would leave the modal empty.
      const detailRefetchCancelled = cardKey
        ? isRefetching(queryClient.getQueryState(cardKey))
        : false;
      const sideRefetchCancelled = sideKey
        ? isRefetching(queryClient.getQueryState(sideKey))
        : false;
      await Promise.all([
        queryClient.cancelQueries({ queryKey: boardKey, exact: true }),
        cardKey && detailRefetchCancelled
          ? queryClient.cancelQueries({ queryKey: cardKey, exact: true })
          : null,
        sideKey && sideRefetchCancelled
          ? queryClient.cancelQueries({ queryKey: sideKey, exact: true })
          : null,
      ]);
      const snapshot = queryClient.getQueryData<BoardDetailDto>(boardKey);
      if (snapshot) {
        const next = optimistic(snapshot, vars);
        if (next && next !== snapshot) {
          queryClient.setQueryData(boardKey, next);
        }
      }
      const detailSnapshot = cardKey ? queryClient.getQueryData<CardDetailDto>(cardKey) : undefined;
      if (detail && cardKey && detailSnapshot) {
        const next = detail.optimistic(detailSnapshot, vars);
        if (next !== detailSnapshot) {
          queryClient.setQueryData(cardKey, next);
        }
      }
      const sideSnapshot = sideKey ? queryClient.getQueryData<TSide>(sideKey) : undefined;
      if (side && sideKey && sideSnapshot !== undefined) {
        const next = side.optimistic(sideSnapshot, vars);
        if (next !== sideSnapshot) {
          queryClient.setQueryData(sideKey, next);
        }
      }
      return {
        snapshot,
        detailSnapshot,
        detailRefetchCancelled,
        sideSnapshot,
        sideRefetchCancelled,
      };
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
          // A rollback re-inserts from the snapshot: never bring back what the server deleted.
          current ? withoutDeleted(rollback(current, snapshot, vars)) : current,
        );
      }
      const detailSnapshot = context?.detailSnapshot;
      if (detail && detailSnapshot && mayRollback) {
        updateDetail(vars, (current) => detail.rollback(current, detailSnapshot, vars));
      }
      const sideSnapshot = context?.sideSnapshot;
      if (side && sideSnapshot !== undefined && mayRollback) {
        updateSide(vars, (current) => side.rollback(current, sideSnapshot, vars));
      }
      const refetchCancelled =
        context?.detailRefetchCancelled === true || context?.sideRefetchCancelled === true;
      if (dependencyFailed) {
        // Also when our own create failed: its rollback only undid the create itself, not what this
        // change did elsewhere (e.g. the "done" counter of a card after ticking a new item).
        if (kind !== 'create' || outcome.needsResync || refetchCancelled) {
          resync(vars);
        }
        return;
      }
      toast.apiError(error);
      onFailed?.(vars);
      // Without a 4xx (network failure, 5xx) the server may still have committed the change, and
      // its socket echo is dropped as our own: refetch instead of trusting the rollback.
      const mayHaveCommitted = !(isApiError(error) && error.isClientError);
      if (
        outcome.needsResync ||
        refetchCancelled ||
        mayHaveCommitted ||
        (isApiError(error) && RESYNC_CODES.has(error.code))
      ) {
        resync(vars);
      }
    },
    onSuccess: (data, vars, context) => {
      const outcome = endMutation(entityId(vars), vars.mutationId, false);
      onServerData?.(data, vars);
      if (commit && outcome.isLatest) {
        queryClient.setQueryData<BoardDetailDto>(boardKey, (current) =>
          current ? withoutDeleted(commit(current, data, vars)) : current,
        );
      }
      const commitDetail = detail?.commit;
      if (commitDetail && outcome.isLatest) {
        updateDetail(vars, (current) => commitDetail(current, data, vars));
      }
      const commitSide = side?.commit;
      if (commitSide && outcome.isLatest) {
        updateSide(vars, (current) => commitSide(current, data, vars));
      }
      if (outcome.needsResync || context.detailRefetchCancelled || context.sideRefetchCancelled) {
        resync(vars);
      }
    },
  });
}
