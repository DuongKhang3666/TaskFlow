import {
  type BoardMemberDto,
  can,
  canWithOwnership,
  type CommentDto,
  type Role,
} from '@taskflow/shared';
import { useCallback, useMemo, useState } from 'react';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { translateApiError } from '../../i18n/error-messages';
import { useT } from '../../i18n/I18nProvider';
import { createMutationId } from '../../lib/mutation-registry';
import { useCurrentUser } from '../auth/AuthProvider';
import { LoadMore } from '../boards/LoadMore';
import { CommentForm } from './CommentForm';
import { CommentsSkeleton } from './CommentsSkeleton';
import { CommentItem } from './CommentItem';
import { isCommentPending, threadComments } from './comments-cache';
import { useCommentThread } from './use-comment-thread';
import type { CommentDraft } from './use-mention-form';
import { useCreateComment, useDeleteComment, useUpdateComment } from './use-comment-mutations';

export interface CardCommentsProps {
  boardId: string;
  cardId: string;
  role: Role;
  currentUserId: string;
  /** Board members: who can be mentioned (US-CARD-07). */
  members: readonly BoardMemberDto[];
  /** The heading is only for assistive tech (a visible tab already names the section). */
  hideHeading?: boolean;
}

/**
 * Comments section of the card modal (US-CARD-05): form on top, then the thread newest first,
 * 20 per page with "load more" (AC2). Creating, editing and deleting are optimistic; other users'
 * changes arrive through the board realtime sync (`comment:*`), our own echoes are dropped.
 * Edit is author-only, delete is `comment:delete` (author, or OWNER/ADMIN): hidden otherwise,
 * the API checks again (AC3).
 */
export function CardComments({
  boardId,
  cardId,
  role,
  currentUserId,
  members,
  hideHeading = false,
}: CardCommentsProps) {
  const t = useT();
  const user = useCurrentUser();
  const query = useCommentThread(boardId, cardId);
  const { mutate: createComment } = useCreateComment(boardId);
  const { mutate: updateComment } = useUpdateComment(boardId);
  const { mutate: deleteComment } = useDeleteComment(boardId);
  const [deleting, setDeleting] = useState<CommentDto | null>(null);

  const comments = useMemo(() => (query.data ? threadComments(query.data) : []), [query.data]);
  // Mentioning yourself would notify nobody.
  const others = useMemo(
    () => members.filter((member) => member.userId !== currentUserId),
    [members, currentUserId],
  );
  const canWrite = can(role, 'comment:write');
  const headingId = `comments-${cardId}`;

  const onCreate = useCallback(
    ({ body, mentions }: CommentDraft, onFailed: (body: string) => void) =>
      createComment({
        mutationId: createMutationId(),
        cardId,
        id: crypto.randomUUID(),
        body,
        mentions,
        author: { id: user.id, name: user.name, avatarUrl: user.avatarUrl },
        createdAt: new Date().toISOString(),
        onFailed,
      }),
    [createComment, cardId, user.id, user.name, user.avatarUrl],
  );

  const onEdit = useCallback(
    (comment: CommentDto, { body, mentions }: CommentDraft) =>
      updateComment({
        mutationId: createMutationId(),
        cardId,
        commentId: comment.id,
        body,
        mentions,
      }),
    [updateComment, cardId],
  );

  const onDelete = useCallback((comment: CommentDto) => setDeleting(comment), []);

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <h3 id={headingId} className={hideHeading ? 'sr-only' : 'text-[17px] font-semibold text-ink'}>
        {t('comment.title')}
      </h3>
      {canWrite ? <CommentForm members={others} onCreate={onCreate} /> : null}
      {query.isPending ? (
        <CommentsSkeleton />
      ) : query.isError && comments.length === 0 ? (
        <p role="alert" className="flex flex-wrap gap-x-2 text-sm text-danger-ink">
          <span>{translateApiError(t, query.error)}</span>
          <button
            type="button"
            onClick={() => void query.refetch()}
            className="font-medium underline focus-visible:outline-2 focus-visible:outline-brand"
          >
            {t('common.retry')}
          </button>
        </p>
      ) : comments.length === 0 ? (
        <p className="text-[15px] text-muted">{t('comment.empty')}</p>
      ) : (
        <ul aria-label={t('comment.listLabel')} className="flex flex-col gap-5">
          {comments.map((comment) => {
            const isAuthor = comment.author.id === currentUserId;
            return (
              <CommentItem
                key={comment.id}
                comment={comment}
                currentUserId={currentUserId}
                members={others}
                pending={isCommentPending(comment)}
                canEdit={isAuthor}
                canDelete={canWithOwnership(role, 'comment:delete', isAuthor)}
                onEdit={onEdit}
                onDelete={onDelete}
              />
            );
          })}
        </ul>
      )}
      <LoadMore query={query} label={t('comment.loadMore')} align="start" />
      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={() => {
          if (deleting) {
            deleteComment({ mutationId: createMutationId(), cardId, commentId: deleting.id });
          }
          setDeleting(null);
        }}
        title={t('comment.deleteTitle')}
        message={t('comment.deleteMessage')}
        confirmLabel={t('comment.deleteConfirm')}
      />
    </section>
  );
}
