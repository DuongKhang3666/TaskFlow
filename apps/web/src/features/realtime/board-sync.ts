import type { BoardDetailDto, CardDetailDto } from '@taskflow/shared';
import { notifyManager, type QueryClient, type QueryKey } from '@tanstack/react-query';
import { isOwnMutation } from '../../lib/mutation-registry';
import { queryKeys } from '../../lib/query-keys';
import type { AppSocket } from '../../lib/socket';
import { startActivitySync } from '../activities/activity-sync';
import { requestBoardResync } from '../boards/board-resync';
import { isDeleted, markDeleted } from '../boards/deleted-entities';
import { isEntityInFlight } from '../boards/mutation-chains';
import { stripLabelFromCardDetails } from '../cards/card-detail-cache';
import { isChecklistStateNewer, noteChecklistState } from '../cards/checklist-clock';
import {
  applyCommentEvent,
  type CommentEvent,
  type CommentThread,
  commentEventCardId,
} from '../comments/comments-cache';
import {
  type ApplyContext,
  applyBoardEvent,
  applyCardDetailEvent,
  type BoardRoomEvent,
  cardIdOfEvent,
} from './apply-board-event';
import { listenBoardRoom } from './board-room-listeners';
import { retainBoardRoom } from './board-rooms';
import { removeBoardQueries } from './cache-cleanup';
import { markEventSeen } from './seen-events';

/**
 * Keeps the TanStack cache of ONE open board in sync with its Socket.IO room (spec 5.6).
 * React-free: `useBoardRealtime` wires the UI side effects through the callbacks.
 *
 * Per event: (1) drop our own echo (`clientMutationId` registered by this tab), (2) drop a seen
 * `eventId`, then (3, 4) `applyBoardEvent` on `['board', boardId]`, `applyCardDetailEvent` on
 * an open `['card', cardId]` and `applyCommentEvent` on its loaded `['card', cardId, 'comments']`.
 * `activity:created` only goes through (2): it feeds the activity feeds (`startActivitySync`),
 * including the activities of this tab's own mutations (nothing optimistic to deduplicate).
 *
 * Freshness:
 * - After every successful join, a board (or card detail) loaded BEFORE the ack may have missed
 *   events: it is refetched (reconnect, back-navigation to a cached board, US-RT-03 AC1). A board
 *   GET that is still running at that moment is restarted.
 * - An event applied while a board GET is running would be overwritten by the older answer:
 *   the board is refetched once more after that GET. The same holds for a comment thread GET,
 *   but then only that thread is refetched (the board did not miss anything).
 * Every refetch goes through `requestBoardResync`, i.e. waits until no optimistic board mutation
 * is in flight (no flicker) and collapses into one request.
 */
export interface BoardSyncOptions {
  socket: AppSocket;
  queryClient: QueryClient;
  boardId: string;
  /** `board:deleted` by someone else. The cached board (if any) is passed for the toast/redirect. */
  onBoardDeleted?: (actorId: string | null, board: BoardDetailDto | undefined) => void;
  /**
   * `card:deleted` of a card shown in the modal (`isCardOpen`). The handler closes the modal and
   * drops the card queries; cards that are not open are dropped here directly.
   */
  isCardOpen?: (cardId: string) => boolean;
  onOpenCardDeleted?: (cardId: string, actorId: string | null) => void;
  /**
   * Someone else moved a card (another list, or another place in its list) and the cache was
   * updated: called in the same notification batch, so both show in one render (US-UI-01).
   */
  onCardMoved?: (cardId: string, actorId: string | null, board: BoardDetailDto) => void;
  warn?: (message: string) => void;
}

const applyContext: ApplyContext = {
  isInFlight: isEntityInFlight,
  isDeleted: (id) => isDeleted(id),
  isChecklistStateNewer,
};

function cardDetailOfBoard(data: unknown, boardId: string): data is CardDetailDto {
  return (
    typeof data === 'object' &&
    data !== null &&
    'boardId' in data &&
    data.boardId === boardId &&
    'attachments' in data
  );
}

function isCommentEvent(event: BoardRoomEvent): event is CommentEvent {
  return (
    event.name === 'comment:created' ||
    event.name === 'comment:updated' ||
    event.name === 'comment:deleted'
  );
}

function isBoardQueryKey(key: readonly unknown[], boardId: string): boolean {
  return key.length === 2 && key[0] === 'board' && key[1] === boardId;
}

/** `['card', cardId]` -> `cardId`, else `null`. */
function detailCardId(key: readonly unknown[]): string | null {
  return key.length === 2 && key[0] === 'card' && typeof key[1] === 'string' ? key[1] : null;
}

/** `['card', cardId, 'comments']` -> `cardId`, else `null`. */
function threadCardId(key: readonly unknown[]): string | null {
  return key.length === 3 &&
    key[0] === 'card' &&
    key[2] === 'comments' &&
    typeof key[1] === 'string'
    ? key[1]
    : null;
}

export function startBoardSync(options: BoardSyncOptions): () => void {
  const { socket, queryClient, boardId } = options;
  const boardKey = queryKeys.board(boardId);
  const queryCache = queryClient.getQueryCache();
  let refetchAfterFetch = false;
  /** Cards whose running thread GET may answer with a state older than an applied event. */
  const threadsToRefetch = new Set<string>();
  /** The same for a card detail GET (first load included) and a checklist change. */
  const detailsToRefetch = new Set<string>();

  const activities = startActivitySync(queryClient, boardId);

  const resync = (cardIds?: Iterable<string>) =>
    requestBoardResync(queryClient, boardId, { cardIds });

  const isBoardFetching = () => queryClient.getQueryState(boardKey)?.fetchStatus === 'fetching';

  /** Card detail queries of this board whose data was loaded before `time`. */
  const cardDetailsOlderThan = (time: number): string[] =>
    queryCache
      .findAll({ queryKey: ['card'] })
      .filter(
        (query) =>
          query.queryKey.length === 2 &&
          cardDetailOfBoard(query.state.data, boardId) &&
          query.state.dataUpdatedAt < time,
      )
      .map((query) => String(query.queryKey[1]));

  const onJoined = ({ ackAt }: { ackAt: number }) => {
    const state = queryClient.getQueryState(boardKey);
    const boardStale =
      state?.fetchStatus === 'fetching' ||
      state?.status === 'error' || // e.g. the first GET failed while offline
      (state?.data !== undefined && state.dataUpdatedAt < ackAt);
    const staleCards = cardDetailsOlderThan(ackAt);
    if (boardStale || staleCards.length > 0) {
      resync(staleCards);
    }
    activities.refreshOlderThan(ackAt);
  };

  const applyToCardDetail = (event: BoardRoomEvent) => {
    const cardId = cardIdOfEvent(event);
    if (cardId === null) {
      return;
    }
    if (event.name === 'card:deleted') {
      if (options.isCardOpen?.(cardId) && options.onOpenCardDeleted) {
        options.onOpenCardDeleted(cardId, event.envelope.actorId);
      } else {
        queryClient.removeQueries({ queryKey: queryKeys.card(cardId) });
      }
      return;
    }
    const cardKey = queryKeys.card(cardId);
    // A detail GET still running may have read the checklist before this change, which no
    // `updatedAt` of the card would tell: once more after it answered (cache subscription below).
    if (
      event.name === 'checklist:changed' &&
      queryClient.getQueryState(cardKey)?.fetchStatus === 'fetching'
    ) {
      detailsToRefetch.add(cardId);
    }
    const detail = queryClient.getQueryData<CardDetailDto>(cardKey);
    if (!detail) {
      return;
    }
    const outcome = applyCardDetailEvent(detail, event, applyContext);
    if (outcome.detail === null) {
      queryClient.removeQueries({ queryKey: cardKey });
    } else if (outcome.detail !== detail) {
      queryClient.setQueryData(cardKey, outcome.detail);
    }
    if (outcome.refetch) {
      resync([cardId]);
    } else if (event.name === 'checklist:changed') {
      // Applied: what is missing in it was deleted, and must not come back with a late event.
      const left = new Set(event.envelope.data.items.map((item) => item.id));
      markDeleted(detail.checklist.flatMap(({ id }) => (left.has(id) ? [] : [id])));
    }
  };

  /** Comment thread of the event's card, when loaded (card modal open or recently open). */
  const applyToCommentThread = (event: CommentEvent) => {
    if (event.name === 'comment:deleted') {
      // A failed delete of ours must not bring it back (comment rollback checks the tombstone).
      markDeleted([event.envelope.data.commentId]);
    }
    const cardId = commentEventCardId(event);
    const threadKey = queryKeys.cardComments(cardId);
    // A thread GET still running (first load included) may answer with a state older than this
    // event: refetch just that thread once it answered (see the cache subscription below).
    if (queryClient.getQueryState(threadKey)?.fetchStatus === 'fetching') {
      threadsToRefetch.add(cardId);
    }
    const thread = queryClient.getQueryData<CommentThread>(threadKey);
    if (!thread) {
      return;
    }
    const outcome = applyCommentEvent(thread, event, applyContext);
    if (outcome.thread !== thread) {
      queryClient.setQueryData(threadKey, outcome.thread);
    }
    if (outcome.refetch) {
      // An optimistic comment mutation of ours is in flight: refetch once board mutations settled.
      resync([cardId]);
    }
  };

  /**
   * Refetches one comment thread or card detail after its GET finished. While an optimistic board
   * mutation is in flight the refetch could flash old values: the board resync (which waits)
   * takes it instead.
   */
  const refetchExact = (cardId: string, queryKey: QueryKey) => {
    if (queryClient.isMutating({ mutationKey: boardKey }) > 0) {
      resync([cardId]);
      return;
    }
    void queryClient.invalidateQueries({ queryKey, exact: true });
  };

  const dispatch = (event: BoardRoomEvent) => {
    const { envelope } = event;
    if (envelope.boardId !== boardId) {
      return;
    }
    if (event.name === 'activity:created') {
      if (markEventSeen(envelope.eventId)) {
        activities.apply(event.envelope.data.activity);
      }
      return;
    }
    // Rule 1: our own echo (ADR-11). Rule 2: duplicate delivery.
    if (isOwnMutation(envelope.clientMutationId) || !markEventSeen(envelope.eventId)) {
      return;
    }
    const board = queryClient.getQueryData<BoardDetailDto>(boardKey);
    if (event.name === 'board:deleted') {
      options.onBoardDeleted?.(envelope.actorId, board);
      return;
    }
    if (board) {
      const outcome = applyBoardEvent(board, event, applyContext);
      if (outcome.deletedIds.length > 0) {
        markDeleted(outcome.deletedIds);
      }
      if (outcome.board !== board) {
        notifyManager.batch(() => {
          queryClient.setQueryData(boardKey, outcome.board);
          if (event.name === 'card:moved') {
            options.onCardMoved?.(event.envelope.data.card.id, envelope.actorId, board);
          }
        });
      }
      if (outcome.resync) {
        resync();
      }
    } else if (event.name === 'card:deleted') {
      markDeleted([event.envelope.data.cardId]);
    } else if (event.name === 'list:deleted') {
      markDeleted([event.envelope.data.listId]);
    } else if (event.name === 'label:deleted') {
      markDeleted([event.envelope.data.labelId]);
    }
    if (event.name === 'label:deleted') {
      // Not tied to one card: every open detail of the board loses the label (spec 9.4).
      stripLabelFromCardDetails(queryClient, boardId, event.envelope.data.labelId);
    }
    if (isBoardFetching()) {
      refetchAfterFetch = true; // the running GET may answer with a state older than this event
    }
    applyToCardDetail(event);
    if (event.name === 'checklist:changed') {
      // After both reducers looked at it. Older than the known state: nothing changes.
      noteChecklistState(event.envelope.data.cardId, envelope.occurredAt);
    }
    if (isCommentEvent(event)) {
      applyToCommentThread(event);
    }
  };

  const unlisten = listenBoardRoom(socket, dispatch);

  const unsubscribeCache = queryCache.subscribe((cacheEvent) => {
    if (cacheEvent.type !== 'updated' || cacheEvent.query.state.fetchStatus !== 'idle') {
      return;
    }
    const { queryKey } = cacheEvent.query;
    if (refetchAfterFetch && isBoardQueryKey(queryKey, boardId)) {
      refetchAfterFetch = false;
      resync();
      return;
    }
    const cardId = threadsToRefetch.size > 0 ? threadCardId(queryKey) : null;
    if (cardId !== null && threadsToRefetch.delete(cardId)) {
      // A failed GET keeps its own error / retry state; a refetch now would only repeat it.
      if (cacheEvent.action.type !== 'error') {
        refetchExact(cardId, queryKeys.cardComments(cardId));
      }
    }
    const detailId = detailsToRefetch.size > 0 ? detailCardId(queryKey) : null;
    if (detailId !== null && detailsToRefetch.delete(detailId)) {
      if (cacheEvent.action.type !== 'error') {
        refetchExact(detailId, queryKeys.card(detailId));
      }
    }
  });

  // Refused (re-)join: the board is gone or no longer ours; BoardPage shows the 404 page.
  const onNotFound = () => removeBoardQueries(queryClient, [boardId]);

  const releaseRoom = retainBoardRoom(socket, boardId, {
    onJoined,
    onNotFound,
    warn: options.warn,
  });

  return () => {
    releaseRoom();
    activities.dispose();
    threadsToRefetch.clear();
    detailsToRefetch.clear();
    unsubscribeCache();
    unlisten();
  };
}
