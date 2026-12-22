import {
  type BoardMemberDto,
  type CommentDto,
  createCommentSchema,
  LIMITS,
} from '@taskflow/shared';
import { type KeyboardEvent, memo, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { useFormat, useT } from '../../i18n/I18nProvider';
import { zodFormResolver } from '../../lib/form';
import { useNow } from '../boards/now-context';
import { CommentBody } from './CommentBody';
import { CommentCounter } from './CommentForm';
import { isEdited } from './comments-cache';
import { MentionTextArea } from './MentionTextArea';
import { type CommentDraft, useMentionForm } from './use-mention-form';

const commentEditSchema = createCommentSchema.pick({ body: true });

export interface CommentItemProps {
  comment: CommentDto;
  currentUserId: string;
  members: readonly BoardMemberDto[];
  /** Created by this tab, the server has not answered yet. */
  pending: boolean;
  canEdit: boolean;
  canDelete: boolean;
  /** Stable callbacks (the list re-renders only the comments that changed). */
  onEdit: (comment: CommentDto, draft: CommentDraft) => void;
  onDelete: (comment: CommentDto) => void;
}

/**
 * One comment: author, relative time (exact time on hover), "(edited)" when `updatedAt > createdAt`
 * (US-CARD-05 AC4), and the plain-text body rendered as React text with `whitespace-pre-wrap`
 * (HTML is shown verbatim, never executed). Edit is author-only; delete follows `comment:delete`
 * (author, or OWNER/ADMIN). Both only hide buttons: the API checks again (AC3).
 */
export const CommentItem = memo(function CommentItem({
  comment,
  currentUserId,
  members,
  pending,
  canEdit,
  canDelete,
  onEdit,
  onDelete,
}: CommentItemProps) {
  const t = useT();
  const format = useFormat();
  const now = useNow();
  const [editing, setEditing] = useState(false);
  const name = comment.author.name;

  return (
    <li data-comment-id={comment.id} className="flex gap-3">
      <Avatar name={name} src={comment.author.avatarUrl} size="sm" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="flex flex-wrap items-baseline gap-x-1.5 text-[15px]">
          <span className="font-semibold text-ink">{name}</span>
          <time
            dateTime={comment.createdAt}
            title={format.dateTime(comment.createdAt)}
            className="text-sm text-muted"
          >
            {format.relativeTime(comment.createdAt, now || undefined)}
          </time>
          {isEdited(comment) ? (
            <span className="text-sm text-muted" title={format.dateTime(comment.updatedAt)}>
              {t('comment.edited')}
            </span>
          ) : null}
          {pending ? (
            <span role="status" className="text-sm text-muted">
              {t('comment.sending')}
            </span>
          ) : null}
        </p>
        {editing ? (
          <CommentEditor
            comment={comment}
            members={members}
            currentUserId={currentUserId}
            onSave={(draft) => {
              setEditing(false);
              if (draft.body !== comment.body) {
                onEdit(comment, draft);
              }
            }}
            onCancel={() => setEditing(false)}
          />
        ) : (
          <CommentBody comment={comment} currentUserId={currentUserId} />
        )}
        {!editing && (canEdit || canDelete) ? (
          <div className="flex gap-4 text-sm">
            {canEdit ? (
              <button
                type="button"
                onClick={() => setEditing(true)}
                aria-label={t('comment.editAria')}
                className="rounded font-medium text-muted underline-offset-2 hover:text-ink hover:underline focus-visible:outline-2 focus-visible:outline-brand"
              >
                {t('common.edit')}
              </button>
            ) : null}
            {canDelete ? (
              <button
                type="button"
                onClick={() => onDelete(comment)}
                aria-label={t('comment.deleteAria', { name })}
                className="rounded font-medium text-muted underline-offset-2 hover:text-danger-ink hover:underline focus-visible:outline-2 focus-visible:outline-danger"
              >
                {t('common.delete')}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </li>
  );
});

interface EditValues {
  body: string;
}

/** Inline edit of one's own comment: Ctrl/Cmd+Enter saves, Escape cancels (the modal stays). */
function CommentEditor({
  comment,
  members,
  currentUserId,
  onSave,
  onCancel,
}: {
  comment: CommentDto;
  members: readonly BoardMemberDto[];
  currentUserId: string;
  onSave: (draft: CommentDraft) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const { handleSubmit, control, formState } = useForm<EditValues>({
    resolver: zodFormResolver(commentEditSchema),
    defaultValues: { body: comment.body },
  });
  const draft = useWatch({ control, name: 'body' });
  const { candidates, onPick, toDraft } = useMentionForm(members, currentUserId, comment.mentions);
  const submit = handleSubmit(({ body }) => onSave(toDraft(body)));

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void submit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    }
  };

  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-2">
      <Controller
        control={control}
        name="body"
        render={({ field }) => (
          <MentionTextArea
            value={field.value}
            onValueChange={field.onChange}
            onBlur={field.onBlur}
            name={field.name}
            members={candidates}
            onPick={onPick}
            label={t('comment.editLabel')}
            hideLabel
            rows={2}
            maxLength={LIMITS.commentBody}
            autoFocus
            hint={t('comment.editHint')}
            error={formState.errors.body}
            onKeyDown={onKeyDown}
            className="field-sizing-content max-h-80 min-h-20 resize-none text-[15px] leading-relaxed"
          />
        )}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm">
          {t('common.save')}
        </Button>
        <Button variant="ghost" size="sm" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
        <CommentCounter length={draft.length} />
      </div>
    </form>
  );
}
