import type { CardSummaryDto, CommentDto, UserSummary } from '@taskflow/shared';
import { queryKeys } from '../../lib/query-keys';
import { findCard, mapCard, OPTIMISTIC_TIMESTAMP } from '../boards/board-cache';
import { isDeleted } from '../boards/deleted-entities';
import { type BoardMutationVars, useBoardMutation } from '../boards/use-board-mutation';
import { commentApi } from './api';
import {
  type CommentThread,
  commitCreatedComment,
  findComment,
  patchComment,
  prependComment,
  reinsertComment,
  removeComment,
  replaceComment,
} from './comments-cache';

/**
 * Optimistic comment mutations (US-CARD-05, spec 5.5). They run through `useBoardMutation`, so
 * they share its rules: board refetches wait until they settled (no flicker of `commentCount`),
 * failures roll back per entity and toast, a network failure / 5xx resyncs. Three caches move
 * together: the thread (`side`), the card's `commentCount` on the board and in the open detail.
 * Our own `comment:*` echoes are skipped (ADR-11), hence the optimistic counters. A comment of
 * this tab still on its way has `updatedAt = OPTIMISTIC_TIMESTAMP` (`isCommentPending`).
 */

function bumpCount<T extends Pick<CardSummaryDto, 'commentCount'>>(card: T, delta: 1 | -1): T {
  const commentCount = Math.max(0, card.commentCount + delta);
  return commentCount === card.commentCount ? card : { ...card, commentCount };
}

interface CommentTarget extends BoardMutationVars {
  cardId: string;
}

export interface CreateCommentVars extends CommentTarget {
  /** Client-generated uuid (ADR-08): the comment can be edited / deleted before the answer. */
  id: string;
  body: string;
  /** People named in the body (US-CARD-07); their ids are sent. */
  mentions: UserSummary[];
  author: UserSummary;
  /** Client time, shown until the server answers. */
  createdAt: string;
  /** Gives the text back to the form (like the quick-add inputs, US-BOARD-03 AC2). */
  onFailed?: (body: string) => void;
}

const idsOf = (users: readonly UserSummary[]) => users.map((user) => user.id);

function optimisticComment(vars: CreateCommentVars): CommentDto {
  return {
    id: vars.id,
    cardId: vars.cardId,
    author: vars.author,
    body: vars.body,
    mentions: vars.mentions,
    createdAt: vars.createdAt,
    updatedAt: OPTIMISTIC_TIMESTAMP,
  };
}

/** POST /cards/:cardId/comments `{ id, body, mentionedUserIds }`: on top of the thread at once (AC1). */
export function useCreateComment(boardId: string) {
  return useBoardMutation<CreateCommentVars, CommentDto, CommentThread>({
    boardId,
    kind: 'create',
    entityId: ({ id }) => id,
    // A card created a moment ago by this tab must exist on the server first.
    dependsOn: ({ cardId }) => [cardId],
    request: ({ cardId, id, body, mentions, mutationId }) =>
      commentApi.create(cardId, { id, body, mentionedUserIds: idsOf(mentions) }, mutationId),
    optimistic: (board, { cardId }) => mapCard(board, cardId, (card) => bumpCount(card, 1)),
    rollback: (board, snapshot, { cardId }) =>
      findCard(snapshot, cardId) ? mapCard(board, cardId, (card) => bumpCount(card, -1)) : board,
    detail: {
      cardId: ({ cardId }) => cardId,
      optimistic: (detail) => bumpCount(detail, 1),
      rollback: (detail) => bumpCount(detail, -1),
    },
    side: {
      cardId: ({ cardId }) => cardId,
      queryKey: ({ cardId }) => queryKeys.cardComments(cardId),
      optimistic: (thread, vars) => prependComment(thread, optimisticComment(vars)),
      rollback: (thread, _snapshot, { id }) => removeComment(thread, id),
      commit: (thread, comment) => commitCreatedComment(thread, comment),
    },
    onFailed: ({ body, onFailed }) => onFailed?.(body),
  });
}

export interface UpdateCommentVars extends CommentTarget {
  commentId: string;
  /** Already parsed by `updateCommentSchema` (trimmed). */
  body: string;
  mentions: UserSummary[];
}

/** PATCH /comments/:commentId `{ body, mentionedUserIds }` (author only, AC3). The board itself does not change. */
export function useUpdateComment(boardId: string) {
  return useBoardMutation<UpdateCommentVars, CommentDto, CommentThread>({
    boardId,
    kind: 'update',
    entityId: ({ commentId }) => commentId,
    request: ({ commentId, body, mentions, mutationId }) =>
      commentApi.update(commentId, { body, mentionedUserIds: idsOf(mentions) }, mutationId),
    optimistic: () => null,
    rollback: (board) => board,
    side: {
      cardId: ({ cardId }) => cardId,
      queryKey: ({ cardId }) => queryKeys.cardComments(cardId),
      optimistic: (thread, { commentId, body, mentions }) =>
        patchComment(thread, commentId, { body, mentions }),
      rollback: (thread, snapshot, { commentId }) => {
        const previous = findComment(snapshot, commentId);
        return previous ? patchComment(thread, commentId, previous) : thread;
      },
      commit: (thread, comment) => replaceComment(thread, comment),
    },
  });
}

export interface DeleteCommentVars extends CommentTarget {
  commentId: string;
}

/** DELETE /comments/:commentId (author, or OWNER/ADMIN for any comment: AC3). */
export function useDeleteComment(boardId: string) {
  return useBoardMutation<DeleteCommentVars, void, CommentThread>({
    boardId,
    kind: 'delete',
    entityId: ({ commentId }) => commentId,
    request: ({ commentId, mutationId }) => commentApi.remove(commentId, mutationId),
    optimistic: (board, { cardId }) => mapCard(board, cardId, (card) => bumpCount(card, -1)),
    rollback: (board, snapshot, { cardId }) =>
      findCard(snapshot, cardId) ? mapCard(board, cardId, (card) => bumpCount(card, 1)) : board,
    detail: {
      cardId: ({ cardId }) => cardId,
      optimistic: (detail) => bumpCount(detail, -1),
      rollback: (detail) => bumpCount(detail, 1),
    },
    side: {
      cardId: ({ cardId }) => cardId,
      queryKey: ({ cardId }) => queryKeys.cardComments(cardId),
      optimistic: (thread, { commentId }) => removeComment(thread, commentId),
      // Never bring back a comment someone else deleted meanwhile (its event tombstoned it).
      rollback: (thread, snapshot, { commentId }) =>
        isDeleted(commentId) ? thread : reinsertComment(thread, snapshot, commentId),
      commit: (thread, _data, { commentId }) => removeComment(thread, commentId),
    },
  });
}
