import type {
  CommentDto,
  CreateCommentInput,
  Paginated,
  UpdateCommentInput,
} from '@taskflow/shared';
import { PAGINATION } from '@taskflow/shared';
import { api } from '../../lib/api-client';

/**
 * REST calls of spec 8.7 (comments). `mutationId` is the `X-Client-Mutation-Id` created with
 * `createMutationId()` (registered for socket echo suppression, ADR-11).
 */
const seg = encodeURIComponent;

/** US-CARD-05 AC2: the newest 20 first, then "load more" with `nextCursor`. */
export const COMMENTS_PAGE_SIZE = PAGINATION.defaultLimit;

export const commentApi = {
  list: (cardId: string, cursor: string | null, signal?: AbortSignal) =>
    api.get<Paginated<CommentDto>>(`/cards/${seg(cardId)}/comments`, {
      query: { cursor, limit: COMMENTS_PAGE_SIZE },
      signal,
    }),
  create: (cardId: string, input: CreateCommentInput, mutationId: string) =>
    api.post<CommentDto>(`/cards/${seg(cardId)}/comments`, input, { mutationId }),
  update: (commentId: string, input: UpdateCommentInput, mutationId: string) =>
    api.patch<CommentDto>(`/comments/${seg(commentId)}`, input, { mutationId }),
  remove: (commentId: string, mutationId: string) =>
    api.delete(`/comments/${seg(commentId)}`, { mutationId }),
};
