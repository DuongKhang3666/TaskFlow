import type { ChecklistItemDto, UpdateChecklistItemInput } from '@taskflow/shared';
import { boardApi } from '../boards/api';
import { appendPosition, findCard, mapCard, OPTIMISTIC_TIMESTAMP } from '../boards/board-cache';
import { markDeleted } from '../boards/deleted-entities';
import { type BoardMutationVars, useBoardMutation } from '../boards/use-board-mutation';
import {
  bumpChecklistCounts,
  findChecklistItem,
  moveChecklistItem,
  patchChecklistItem,
  reinsertChecklistItem,
  removeChecklistItem,
  replaceChecklistItem,
  upsertChecklistItem,
} from './checklist-cache';
import { noteChecklistState } from './checklist-clock';

/**
 * Optimistic checklist mutations (US-CARD-06 AC4) on `useBoardMutation`: the items change in the
 * open card detail, the `n/m` counters on the board card, both undone per item on failure. Our
 * own `checklist:changed` echoes are skipped (ADR-11).
 */

/**
 * Requests that depend on the order of the items (create = "append", move) are sent one after
 * another per card, so items typed quickly keep the order they were typed in.
 */
const orderQueue = (cardId: string) => `checklist:${cardId}`;

/** An event older than our own answer must not put the previous state back. */
const noteOwnChange = ({ cardId, updatedAt }: ChecklistItemDto) =>
  noteChecklistState(cardId, updatedAt);

interface ChecklistVars extends BoardMutationVars {
  cardId: string;
}

interface CreateItemVars extends ChecklistVars {
  /** Client-generated uuid (ADR-08). */
  id: string;
  title: string;
  /** Gives the title back to the input. */
  onFailed?: (title: string) => void;
}

/** POST /cards/:cardId/checklist: the item appears last at once. */
export function useCreateChecklistItem(boardId: string) {
  return useBoardMutation<CreateItemVars, ChecklistItemDto>({
    boardId,
    kind: 'create',
    entityId: ({ id }) => id,
    dependsOn: ({ cardId }) => [cardId, orderQueue(cardId)],
    request: ({ cardId, id, title, mutationId }) =>
      boardApi.createChecklistItem(cardId, { id, title }, mutationId),
    optimistic: (board, { cardId }) =>
      mapCard(board, cardId, (card) => bumpChecklistCounts(card, 1, 0)),
    rollback: (board, snapshot, { cardId }) =>
      findCard(snapshot, cardId)
        ? mapCard(board, cardId, (card) => bumpChecklistCounts(card, -1, 0))
        : board,
    detail: {
      cardId: ({ cardId }) => cardId,
      optimistic: (detail, { cardId, id, title }) =>
        upsertChecklistItem(detail, {
          id,
          cardId,
          title,
          done: false,
          position: appendPosition(detail.checklist),
          createdAt: OPTIMISTIC_TIMESTAMP,
          updatedAt: OPTIMISTIC_TIMESTAMP,
        }),
      rollback: (detail, _snapshot, { id }) => removeChecklistItem(detail, id),
      commit: (detail, item) => upsertChecklistItem(detail, item),
    },
    onServerData: noteOwnChange,
    onFailed: ({ title, onFailed }) => onFailed?.(title),
  });
}

interface UpdateItemVars extends ChecklistVars {
  itemId: string;
  /** Already parsed by `updateChecklistItemSchema`. */
  input: UpdateChecklistItemInput;
}

const doneDelta = (input: UpdateChecklistItemInput) =>
  input.done === undefined ? 0 : input.done ? 1 : -1;

/** PATCH /checklist-items/:itemId `{ title?, done? }`. */
export function useUpdateChecklistItem(boardId: string) {
  return useBoardMutation<UpdateItemVars, ChecklistItemDto>({
    boardId,
    kind: 'update',
    entityId: ({ itemId }) => itemId,
    request: ({ itemId, input, mutationId }) =>
      boardApi.updateChecklistItem(itemId, input, mutationId),
    optimistic: (board, { cardId, input }) =>
      mapCard(board, cardId, (card) => bumpChecklistCounts(card, 0, doneDelta(input))),
    rollback: (board, _snapshot, { cardId, input }) =>
      mapCard(board, cardId, (card) => bumpChecklistCounts(card, 0, -doneDelta(input))),
    detail: {
      cardId: ({ cardId }) => cardId,
      optimistic: (detail, { itemId, input }) => patchChecklistItem(detail, itemId, input),
      rollback: (detail, snapshot, { itemId, input }) => {
        const previous = findChecklistItem(snapshot, itemId);
        return previous
          ? patchChecklistItem(detail, itemId, {
              ...(input.title !== undefined ? { title: previous.title } : {}),
              ...(input.done !== undefined ? { done: previous.done } : {}),
            })
          : detail;
      },
      commit: (detail, item) => replaceChecklistItem(detail, item),
    },
    onServerData: noteOwnChange,
  });
}

interface MoveItemVars extends ChecklistVars {
  itemId: string;
  afterItemId: string | null;
}

/** POST /checklist-items/:itemId/move `{ afterItemId }`. The board card does not change. */
export function useMoveChecklistItem(boardId: string) {
  return useBoardMutation<MoveItemVars, ChecklistItemDto>({
    boardId,
    kind: 'update',
    entityId: ({ itemId }) => itemId,
    dependsOn: ({ cardId, afterItemId }) => [orderQueue(cardId), afterItemId],
    request: ({ itemId, afterItemId, mutationId }) =>
      boardApi.moveChecklistItem(itemId, { afterItemId }, mutationId),
    optimistic: () => null,
    rollback: (board) => board,
    detail: {
      cardId: ({ cardId }) => cardId,
      optimistic: (detail, { itemId, afterItemId }) =>
        moveChecklistItem(detail, itemId, afterItemId),
      rollback: (detail, snapshot, { itemId }) => {
        const previous = findChecklistItem(snapshot, itemId);
        return previous
          ? patchChecklistItem(detail, itemId, { position: previous.position })
          : detail;
      },
      commit: (detail, item) => replaceChecklistItem(detail, item),
    },
    onServerData: noteOwnChange,
  });
}

interface DeleteItemVars extends ChecklistVars {
  itemId: string;
  /** The item counted as done when it was deleted. */
  done: boolean;
}

/** DELETE /checklist-items/:itemId. */
export function useDeleteChecklistItem(boardId: string) {
  return useBoardMutation<DeleteItemVars, void>({
    boardId,
    kind: 'delete',
    entityId: ({ itemId }) => itemId,
    request: ({ itemId, mutationId }) => boardApi.deleteChecklistItem(itemId, mutationId),
    // An event sent before the delete still carries the item (its payload is the whole list).
    onServerData: (_data, { itemId }) => markDeleted([itemId]),
    optimistic: (board, { cardId, done }) =>
      mapCard(board, cardId, (card) => bumpChecklistCounts(card, -1, done ? -1 : 0)),
    rollback: (board, snapshot, { cardId, done }) =>
      findCard(snapshot, cardId)
        ? mapCard(board, cardId, (card) => bumpChecklistCounts(card, 1, done ? 1 : 0))
        : board,
    detail: {
      cardId: ({ cardId }) => cardId,
      optimistic: (detail, { itemId }) => removeChecklistItem(detail, itemId),
      rollback: (detail, snapshot, { itemId }) => reinsertChecklistItem(detail, snapshot, itemId),
      commit: (detail, _data, { itemId }) => removeChecklistItem(detail, itemId),
    },
  });
}
