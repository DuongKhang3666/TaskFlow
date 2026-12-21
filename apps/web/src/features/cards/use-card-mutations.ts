import type { CardDetailDto, CardSummaryDto, UpdateCardInput } from '@taskflow/shared';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../lib/query-keys';
import { boardApi } from '../boards/api';
import {
  appendPosition,
  cardsOfList,
  findCard,
  mapCard,
  moveCard,
  OPTIMISTIC_TIMESTAMP,
  reinsertCard,
  removeCard,
  replaceCard,
  restoreCardPlace,
  toCardSummary,
  upsertCard,
} from '../boards/board-cache';
import { type BoardMutationVars, useBoardMutation } from '../boards/use-board-mutation';
import {
  type CardFieldPatch,
  fieldsFromUpdate,
  fieldsOfUpdate,
  type MembershipField,
  mergeServerCard,
  patchCardFields,
  restoreCardFields,
  restoreMembership,
  setMembership,
} from './card-fields';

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
        checklistTotal: 0,
        checklistDone: 0,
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

export interface UpdateCardVars extends BoardMutationVars {
  cardId: string;
  /** Already parsed by `updateCardSchema` (description normalised: blank -> null). */
  input: UpdateCardInput;
  /** Client time of the request: optimistic `completedAt` for `completed: true`. */
  requestedAt: string;
}

/** Board summaries have no `description`. */
function summaryPatch({ description: _description, ...patch }: CardFieldPatch): CardFieldPatch {
  return patch;
}

/**
 * PATCH /cards/:cardId `{ title?, description?, dueAt?, completed? }` (US-CARD-01, US-CARD-02),
 * optimistic on the board card and on the open card detail; the answer is a `CardDetailDto`.
 */
export function useUpdateCard(boardId: string) {
  return useBoardMutation<UpdateCardVars, CardDetailDto>({
    boardId,
    kind: 'update',
    entityId: ({ cardId }) => cardId,
    request: ({ cardId, input, mutationId }) => boardApi.updateCard(cardId, input, mutationId),
    optimistic: (board, { cardId, input, requestedAt }) =>
      mapCard(board, cardId, (card) =>
        patchCardFields(card, summaryPatch(fieldsFromUpdate(input, card, requestedAt))),
      ),
    rollback: (board, snapshot, { cardId, input }) => {
      const previous = findCard(snapshot, cardId);
      return previous
        ? mapCard(board, cardId, (card) => restoreCardFields(card, previous, fieldsOfUpdate(input)))
        : board;
    },
    commit: (board, card) => replaceCard(board, toCardSummary(card)),
    detail: {
      cardId: ({ cardId }) => cardId,
      optimistic: (detail, { input, requestedAt }) =>
        patchCardFields(detail, fieldsFromUpdate(input, detail, requestedAt)),
      rollback: (detail, snapshot, { input }) =>
        restoreCardFields(detail, snapshot, fieldsOfUpdate(input)),
      commit: (detail, card) => mergeServerCard(detail, card),
    },
  });
}

interface MoveCardVars extends BoardMutationVars {
  cardId: string;
  listId: string;
  afterCardId: string | null;
}

/** POST /cards/:cardId/move `{ listId, afterCardId }` (US-BOARD-04, spec 5.5). */
export function useMoveCard(boardId: string) {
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
    detail: {
      cardId: ({ cardId }) => cardId,
      optimistic: (detail) => detail,
      rollback: (detail) => detail,
      commit: (detail, card) => mergeServerCard(detail, card),
    },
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

export interface MembershipVars extends BoardMutationVars {
  cardId: string;
  /** User id (assignees) or label id (card labels). */
  id: string;
  /** `true` = PUT (add), `false` = DELETE (remove). */
  present: boolean;
}

/**
 * Shared shape of the idempotent `204` toggles (assignees, card labels): optimistic add/remove on
 * the board card and the open detail, undone per id on failure. There is no server entity to write
 * back; the server's `card:updated` echo is ours and is skipped (ADR-11).
 */
function useMembershipMutation(
  boardId: string,
  field: MembershipField,
  request: (vars: MembershipVars) => Promise<void>,
  /** Also wait for the label being created by this tab (none for users). */
  dependsOnId: boolean,
) {
  return useBoardMutation<MembershipVars, void>({
    boardId,
    kind: 'update',
    entityId: ({ cardId }) => cardId,
    dependsOn: ({ id }) => (dependsOnId ? [id] : []),
    request,
    optimistic: (board, { cardId, id, present }) =>
      mapCard(board, cardId, (card) => setMembership(card, field, id, present)),
    rollback: (board, snapshot, { cardId, id }) => {
      const previous = findCard(snapshot, cardId);
      return previous
        ? mapCard(board, cardId, (card) => restoreMembership(card, previous, field, id))
        : board;
    },
    detail: {
      cardId: ({ cardId }) => cardId,
      optimistic: (detail, { id, present }) => setMembership(detail, field, id, present),
      rollback: (detail, snapshot, { id }) => restoreMembership(detail, snapshot, field, id),
    },
  });
}

/** PUT / DELETE /cards/:cardId/assignees/:userId (US-CARD-03). */
export function useSetAssignee(boardId: string) {
  return useMembershipMutation(
    boardId,
    'assigneeIds',
    ({ cardId, id, present, mutationId }) => boardApi.setAssignee(cardId, id, present, mutationId),
    false,
  );
}

/** PUT / DELETE /cards/:cardId/labels/:labelId (US-CARD-04). */
export function useSetCardLabel(boardId: string) {
  return useMembershipMutation(
    boardId,
    'labelIds',
    ({ cardId, id, present, mutationId }) => boardApi.setCardLabel(cardId, id, present, mutationId),
    true,
  );
}
