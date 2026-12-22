import type {
  BoardDetailDto,
  BoardDto,
  CardDetailDto,
  CardSummaryDto,
  ChecklistItemDto,
  CreateCardInput,
  CreateChecklistItemInput,
  CreateLabelInput,
  CreateListInput,
  LabelDto,
  ListDto,
  MoveCardInput,
  MoveChecklistItemInput,
  MoveListInput,
  UpdateBoardInput,
  UpdateCardInput,
  UpdateChecklistItemInput,
  UpdateLabelInput,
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

  // --- card details (WP 2.2) ---
  getCard: (cardId: string, signal?: AbortSignal) =>
    api.get<CardDetailDto>(`/cards/${seg(cardId)}`, { signal }),
  /** `PUT` / `DELETE /cards/:cardId/assignees/:userId` (idempotent, `204`). */
  setAssignee: (cardId: string, userId: string, assigned: boolean, mutationId: string) =>
    assigned
      ? api.put<void>(`/cards/${seg(cardId)}/assignees/${seg(userId)}`, undefined, { mutationId })
      : api.delete(`/cards/${seg(cardId)}/assignees/${seg(userId)}`, { mutationId }),
  /** `PUT` / `DELETE /cards/:cardId/labels/:labelId` (idempotent, `204`). */
  setCardLabel: (cardId: string, labelId: string, attached: boolean, mutationId: string) =>
    attached
      ? api.put<void>(`/cards/${seg(cardId)}/labels/${seg(labelId)}`, undefined, { mutationId })
      : api.delete(`/cards/${seg(cardId)}/labels/${seg(labelId)}`, { mutationId }),

  // --- checklist (US-CARD-06) ---
  createChecklistItem: (cardId: string, input: CreateChecklistItemInput, mutationId: string) =>
    api.post<ChecklistItemDto>(`/cards/${seg(cardId)}/checklist`, input, { mutationId }),
  updateChecklistItem: (itemId: string, input: UpdateChecklistItemInput, mutationId: string) =>
    api.patch<ChecklistItemDto>(`/checklist-items/${seg(itemId)}`, input, { mutationId }),
  moveChecklistItem: (itemId: string, input: MoveChecklistItemInput, mutationId: string) =>
    api.post<ChecklistItemDto>(`/checklist-items/${seg(itemId)}/move`, input, { mutationId }),
  deleteChecklistItem: (itemId: string, mutationId: string) =>
    api.delete(`/checklist-items/${seg(itemId)}`, { mutationId }),

  // --- board labels ---
  createLabel: (boardId: string, input: CreateLabelInput, mutationId: string) =>
    api.post<LabelDto>(`/boards/${seg(boardId)}/labels`, input, { mutationId }),
  updateLabel: (labelId: string, input: UpdateLabelInput, mutationId: string) =>
    api.patch<LabelDto>(`/labels/${seg(labelId)}`, input, { mutationId }),
  deleteLabel: (labelId: string, mutationId: string) =>
    api.delete(`/labels/${seg(labelId)}`, { mutationId }),
};
