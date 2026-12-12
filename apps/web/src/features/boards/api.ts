import type {
  BoardDetailDto,
  BoardDto,
  CardDetailDto,
  CardSummaryDto,
  CreateCardInput,
  CreateListInput,
  ListDto,
  MoveCardInput,
  MoveListInput,
  UpdateBoardInput,
  UpdateCardInput,
  UpdateListInput,
} from '@taskflow/shared';
import { api } from '../../lib/api-client';

/**
 * REST calls of spec 8.5 / 8.6 used by the board. `mutationId` is the `X-Client-Mutation-Id`
 * created with `createMutationId()` (registered for socket echo suppression, ADR-11).
 */
const seg = encodeURIComponent;

export const boardApi = {
  getBoard: (boardId: string, signal?: AbortSignal) =>
    api.get<BoardDetailDto>(`/boards/${seg(boardId)}`, { signal }),
  updateBoard: (boardId: string, input: UpdateBoardInput, mutationId: string) =>
    api.patch<BoardDto>(`/boards/${seg(boardId)}`, input, { mutationId }),
  deleteBoard: (boardId: string, mutationId: string) =>
    api.delete(`/boards/${seg(boardId)}`, { mutationId }),

  createList: (boardId: string, input: CreateListInput, mutationId: string) =>
    api.post<ListDto>(`/boards/${seg(boardId)}/lists`, input, { mutationId }),
  updateList: (listId: string, input: UpdateListInput, mutationId: string) =>
    api.patch<ListDto>(`/lists/${seg(listId)}`, input, { mutationId }),
  moveList: (listId: string, input: MoveListInput, mutationId: string) =>
    api.post<ListDto>(`/lists/${seg(listId)}/move`, input, { mutationId }),
  deleteList: (listId: string, mutationId: string) =>
    api.delete(`/lists/${seg(listId)}`, { mutationId }),

  createCard: (listId: string, input: CreateCardInput, mutationId: string) =>
    api.post<CardSummaryDto>(`/lists/${seg(listId)}/cards`, input, { mutationId }),
  updateCard: (cardId: string, input: UpdateCardInput, mutationId: string) =>
    api.patch<CardDetailDto>(`/cards/${seg(cardId)}`, input, { mutationId }),
  moveCard: (cardId: string, input: MoveCardInput, mutationId: string) =>
    api.post<CardSummaryDto>(`/cards/${seg(cardId)}/move`, input, { mutationId }),
  deleteCard: (cardId: string, mutationId: string) =>
    api.delete(`/cards/${seg(cardId)}`, { mutationId }),
};
