import type {
  BoardDetailDto,
  CreateLabelInput,
  LabelDto,
  UpdateLabelInput,
} from '@taskflow/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from '../../components/ui/Toaster';
import { createMutationId } from '../../lib/mutation-registry';
import { queryKeys } from '../../lib/query-keys';
import { boardApi } from '../boards/api';
import {
  findLabel,
  patchLabel,
  reinsertLabel,
  removeLabel,
  replaceLabel,
  upsertLabel,
} from '../boards/board-cache';
import { type BoardMutationVars, useBoardMutation } from '../boards/use-board-mutation';
import { stripLabelFromCardDetails } from './card-detail-cache';

interface CreateLabelVars {
  input: CreateLabelInput;
}

/**
 * POST /boards/:boardId/labels (US-CARD-04 AC1). Not optimistic: `createLabelSchema` takes no
 * client id (contract proposal in the WP 2.2 report), so the label only exists once the server
 * answers; the picker shows a busy button meanwhile. The answer is added to the board cache
 * (our own `label:created` echo is skipped).
 */
export function useCreateLabel(boardId: string) {
  const queryClient = useQueryClient();
  const toast = useToast();
  return useMutation<LabelDto, unknown, CreateLabelVars>({
    mutationKey: queryKeys.board(boardId),
    mutationFn: ({ input }) => boardApi.createLabel(boardId, input, createMutationId()),
    onSuccess: (label) => {
      queryClient.setQueryData<BoardDetailDto>(queryKeys.board(boardId), (board) =>
        board ? upsertLabel(board, label) : board,
      );
    },
    onError: (error) => toast.apiError(error),
  });
}

interface UpdateLabelVars extends BoardMutationVars {
  labelId: string;
  input: UpdateLabelInput;
}

/** PATCH /labels/:labelId `{ name?, color? }`, optimistic. */
export function useUpdateLabel(boardId: string) {
  return useBoardMutation<UpdateLabelVars, LabelDto>({
    boardId,
    kind: 'update',
    entityId: ({ labelId }) => labelId,
    request: ({ labelId, input, mutationId }) => boardApi.updateLabel(labelId, input, mutationId),
    optimistic: (board, { labelId, input }) => patchLabel(board, labelId, input),
    rollback: (board, snapshot, { labelId, input }) => {
      const previous = findLabel(snapshot, labelId);
      return previous
        ? patchLabel(board, labelId, {
            ...(input.name !== undefined ? { name: previous.name } : {}),
            ...(input.color !== undefined ? { color: previous.color } : {}),
          })
        : board;
    },
    commit: (board, label) => replaceLabel(board, label),
  });
}

interface DeleteLabelVars extends BoardMutationVars {
  labelId: string;
}

/**
 * DELETE /labels/:labelId (US-CARD-04 AC3, OWNER/ADMIN): optimistic, the label disappears from
 * the board and from every card at once; the open card details follow once the server agreed.
 */
export function useDeleteLabel(boardId: string) {
  const queryClient = useQueryClient();
  return useBoardMutation<DeleteLabelVars, void>({
    boardId,
    kind: 'delete',
    entityId: ({ labelId }) => labelId,
    request: ({ labelId, mutationId }) => boardApi.deleteLabel(labelId, mutationId),
    optimistic: (board, { labelId }) => removeLabel(board, labelId),
    rollback: (board, snapshot, { labelId }) => reinsertLabel(board, snapshot, labelId),
    commit: (board, _data, { labelId }) => removeLabel(board, labelId),
    onServerData: (_data, { labelId }) => stripLabelFromCardDetails(queryClient, boardId, labelId),
  });
}
