import type { CardDetailDto, CardSummaryDto } from '@taskflow/shared';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../lib/query-keys';
import { boardApi } from '../boards/api';
import {
  appendPosition,
  cardsOfList,
  findCard,
  moveCard,
  OPTIMISTIC_TIMESTAMP,
  patchCard,
  reinsertCard,
  removeCard,
  replaceCard,
  restoreCardPlace,
  toCardSummary,
  upsertCard,
} from '../boards/board-cache';
import { type BoardMutationVars, useBoardMutation } from '../boards/use-board-mutation';

/** Mirrors a summary from the server into an open `['card', cardId]` detail, if cached. */
function useSyncCardDetail() {
  const queryClient = useQueryClient();
  return (summary: CardSummaryDto) => {
    queryClient.setQueryData<CardDetailDto>(queryKeys.card(summary.id), (detail) =>
      detail ? { ...detail, ...summary } : detail,
    );
  };
}

interface CreateCardVars extends BoardMutationVars {
  /** Client-generated uuid (ADR-08): the card can be dragged/renamed before the server answers. */
  id: string;
  listId: string;
  title: string;
  createdById: string;
  /** Gives the title back to the quick-add input (US-BOARD-03 AC2). */
  onFailed?: (title: string) => void;
}

/** POST /lists/:listId/cards; the card appears at the end of the list at once (US-BOARD-03). */
export function useCreateCard(boardId: string) {
  return useBoardMutation<CreateCardVars, CardSummaryDto>({
    boardId,
    kind: 'create',
    entityId: ({ id }) => id,
    dependsOn: ({ listId }) => [listId],
    request: ({ id, listId, title, mutationId }) =>
      boardApi.createCard(listId, { id, title }, mutationId),
    optimistic: (board, { id, listId, title, createdById }) =>
      upsertCard(board, {
        id,
        boardId,
        listId,
        title,
        position: appendPosition(cardsOfList(board, listId)),
        dueAt: null,
        completedAt: null,
        assigneeIds: [],
        labelIds: [],
        commentCount: 0,
        attachmentCount: 0,
        hasDescription: false,
        createdById,
        createdAt: OPTIMISTIC_TIMESTAMP,
        updatedAt: OPTIMISTIC_TIMESTAMP,
      }),
    rollback: (board, _snapshot, { id }) => removeCard(board, id),
    commit: (board, card) => upsertCard(board, toCardSummary(card)),
    onFailed: ({ title, onFailed }) => onFailed?.(title),
  });
}

interface RenameCardVars extends BoardMutationVars {
  cardId: string;
  title: string;
}

/** PATCH /cards/:cardId `{ title }` (answers a `CardDetailDto`). */
export function useRenameCard(boardId: string) {
  const syncDetail = useSyncCardDetail();
  return useBoardMutation<RenameCardVars, CardDetailDto>({
    boardId,
    kind: 'update',
    entityId: ({ cardId }) => cardId,
    request: ({ cardId, title, mutationId }) => boardApi.updateCard(cardId, { title }, mutationId),
    optimistic: (board, { cardId, title }) => patchCard(board, cardId, { title }),
    rollback: (board, snapshot, { cardId }) => {
      const previous = findCard(snapshot, cardId);
      return previous ? patchCard(board, cardId, { title: previous.title }) : board;
    },
    commit: (board, card) => replaceCard(board, toCardSummary(card)),
    onServerData: (card) => syncDetail(toCardSummary(card)),
  });
}

interface MoveCardVars extends BoardMutationVars {
  cardId: string;
  listId: string;
  afterCardId: string | null;
}

/** POST /cards/:cardId/move `{ listId, afterCardId }` (US-BOARD-04, spec 5.5). */
export function useMoveCard(boardId: string) {
  const syncDetail = useSyncCardDetail();
  return useBoardMutation<MoveCardVars, CardSummaryDto>({
    boardId,
    kind: 'update',
    entityId: ({ cardId }) => cardId,
    dependsOn: ({ listId, afterCardId }) => [listId, afterCardId],
    request: ({ cardId, listId, afterCardId, mutationId }) =>
      boardApi.moveCard(cardId, { listId, afterCardId }, mutationId),
    optimistic: (board, { cardId, listId, afterCardId }) =>
      moveCard(board, cardId, listId, afterCardId),
    rollback: (board, snapshot, { cardId }) => restoreCardPlace(board, snapshot, cardId),
    commit: (board, card) => replaceCard(board, toCardSummary(card)),
    onServerData: (card) => syncDetail(toCardSummary(card)),
  });
}

interface DeleteCardVars extends BoardMutationVars {
  cardId: string;
}

/** DELETE /cards/:cardId, optimistic (US-BOARD-05 AC1). */
export function useDeleteCard(boardId: string) {
  const queryClient = useQueryClient();
  return useBoardMutation<DeleteCardVars, void>({
    boardId,
    kind: 'delete',
    entityId: ({ cardId }) => cardId,
    request: ({ cardId, mutationId }) => boardApi.deleteCard(cardId, mutationId),
    optimistic: (board, { cardId }) => removeCard(board, cardId),
    rollback: (board, snapshot, { cardId }) => reinsertCard(board, snapshot, cardId),
    // Idempotent: a refetch that landed meanwhile may have brought the card back.
    commit: (board, _data, { cardId }) => removeCard(board, cardId),
    onServerData: (_data, { cardId }) => {
      queryClient.removeQueries({ queryKey: queryKeys.card(cardId) });
    },
  });
}
