import type {
  BoardDetailDto,
  BoardDto,
  ListDto,
  UpdateBoardInput,
  UpdateListInput,
} from '@taskflow/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createMutationId } from '../../lib/mutation-registry';
import { queryKeys } from '../../lib/query-keys';
import { boardApi } from './api';
import {
  appendColor,
  appendPosition,
  findList,
  moveList,
  OPTIMISTIC_TIMESTAMP,
  patchBoard,
  patchList,
  reinsertList,
  removeList,
  replaceBoard,
  replaceList,
  upsertList,
} from './board-cache';
import { type BoardMutationVars, useBoardMutation } from './use-board-mutation';

// --- board ---------------------------------------------------------------------------------------

interface UpdateBoardVars extends BoardMutationVars {
  input: UpdateBoardInput;
}

/** PATCH /boards/:boardId (title / color), optimistic. */
export function useUpdateBoard(boardId: string) {
  const queryClient = useQueryClient();
  return useBoardMutation<UpdateBoardVars, BoardDto>({
    boardId,
    kind: 'update',
    entityId: () => boardId,
    request: ({ input, mutationId }) => boardApi.updateBoard(boardId, input, mutationId),
    optimistic: (board, { input }) => patchBoard(board, input),
    rollback: (board, snapshot, { input }) =>
      patchBoard(board, {
        ...(input.title !== undefined ? { title: snapshot.board.title } : {}),
        ...(input.color !== undefined ? { color: snapshot.board.color } : {}),
      }),
    commit: (board, dto) => replaceBoard(board, dto),
    onServerData: (dto) => {
      // Keep the workspace board list (frontend-shell's page) in sync without a refetch.
      queryClient.setQueryData<BoardDto[]>(queryKeys.workspaceBoards(dto.workspaceId), (boards) =>
        boards?.map((item) => (item.id === dto.id ? dto : item)),
      );
    },
  });
}

/**
 * DELETE /boards/:boardId. Not optimistic: the page navigates away on success, then drops the
 * `['board', id]` query (after navigating, so the unmounting page does not refetch it).
 */
export function useDeleteBoard(boardId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: queryKeys.board(boardId),
    mutationFn: () => boardApi.deleteBoard(boardId, createMutationId()),
    onSuccess: () => {
      const detail = queryClient.getQueryData<BoardDetailDto>(queryKeys.board(boardId));
      if (detail) {
        queryClient.setQueryData<BoardDto[]>(
          queryKeys.workspaceBoards(detail.board.workspaceId),
          (boards) => boards?.filter((item) => item.id !== boardId),
        );
      }
    },
  });
}

// --- lists ---------------------------------------------------------------------------------------

interface CreateListVars extends BoardMutationVars {
  id: string;
  title: string;
}

/** POST /boards/:boardId/lists with a client id; the list appears at the end immediately. */
export function useCreateList(boardId: string) {
  return useBoardMutation<CreateListVars, ListDto>({
    boardId,
    kind: 'create',
    entityId: ({ id }) => id,
    request: ({ id, title, mutationId }) => boardApi.createList(boardId, { id, title }, mutationId),
    optimistic: (board, { id, title }) =>
      upsertList(board, {
        id,
        boardId,
        title,
        color: appendColor(board.lists),
        position: appendPosition(board.lists),
        createdAt: OPTIMISTIC_TIMESTAMP,
        updatedAt: OPTIMISTIC_TIMESTAMP,
      }),
    rollback: (board, _snapshot, { id }) => removeList(board, id),
    commit: (board, list) => upsertList(board, list),
  });
}

interface UpdateListVars extends BoardMutationVars {
  listId: string;
  input: UpdateListInput;
}

/** PATCH /lists/:listId `{ title?, color? }`, optimistic (US-LIST-02 AC2). */
export function useUpdateList(boardId: string) {
  return useBoardMutation<UpdateListVars, ListDto>({
    boardId,
    kind: 'update',
    entityId: ({ listId }) => listId,
    request: ({ listId, input, mutationId }) => boardApi.updateList(listId, input, mutationId),
    optimistic: (board, { listId, input }) => patchList(board, listId, input),
    rollback: (board, snapshot, { listId, input }) => {
      const previous = findList(snapshot, listId);
      return previous
        ? patchList(board, listId, {
            ...(input.title !== undefined ? { title: previous.title } : {}),
            ...(input.color !== undefined ? { color: previous.color } : {}),
          })
        : board;
    },
    commit: (board, list) => replaceList(board, list),
  });
}

interface MoveListVars extends BoardMutationVars {
  listId: string;
  afterListId: string | null;
}

/** POST /lists/:listId/move `{ afterListId }` (US-BOARD-02 AC2/AC3). */
export function useMoveList(boardId: string) {
  return useBoardMutation<MoveListVars, ListDto>({
    boardId,
    kind: 'update',
    entityId: ({ listId }) => listId,
    dependsOn: ({ afterListId }) => [afterListId],
    request: ({ listId, afterListId, mutationId }) =>
      boardApi.moveList(listId, { afterListId }, mutationId),
    optimistic: (board, { listId, afterListId }) => moveList(board, listId, afterListId),
    rollback: (board, snapshot, { listId }) => {
      const previous = findList(snapshot, listId);
      return previous ? patchList(board, listId, { position: previous.position }) : board;
    },
    commit: (board, list) => replaceList(board, list),
  });
}

interface DeleteListVars extends BoardMutationVars {
  listId: string;
}

/** DELETE /lists/:listId (cascades to its cards), optimistic. */
export function useDeleteList(boardId: string) {
  return useBoardMutation<DeleteListVars, void>({
    boardId,
    kind: 'delete',
    entityId: ({ listId }) => listId,
    request: ({ listId, mutationId }) => boardApi.deleteList(listId, mutationId),
    optimistic: (board, { listId }) => removeList(board, listId),
    rollback: (board, snapshot, { listId }) => reinsertList(board, snapshot, listId),
    // Idempotent: a refetch that landed meanwhile may have brought the list back.
    commit: (board, _data, { listId }) => removeList(board, listId),
  });
}
